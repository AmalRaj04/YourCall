// Spike S6, part 1 (ADR-16): Messages API through OpenRouter's Anthropic-compatible endpoint.
// Checks: model ids, plain request, streaming first-token latency, streaming tool use, prompt caching.
// Usage: pnpm --ignore-workspace install && pnpm messages   (optional: S6_RUNS=20 S6_REGION=india)
import Anthropic from '@anthropic-ai/sdk';
import { mkdirSync, writeFileSync } from 'node:fs';
import { ms, percentile, requireOpenRouterEnv } from './env.ts';

const { baseURL, authToken } = requireOpenRouterEnv();
const RUNS = Number(process.env.S6_RUNS ?? '20');
const REGION = process.env.S6_REGION ?? 'india';
const client = new Anthropic({ baseURL, authToken, apiKey: null, maxRetries: 0 });

type Check = { name: string; pass: boolean; detail: string };
const checks: Check[] = [];
const record = (name: string, pass: boolean, detail: string): void => {
  checks.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: ${detail}`);
};

function errText(e: unknown): string {
  if (e instanceof Anthropic.APIError) return `HTTP ${String(e.status)} ${e.message}`.slice(0, 300);
  return (e instanceof Error ? e.message : String(e)).slice(0, 300);
}

// 1. Discover Claude model ids OpenRouter lists, then find which string the messages endpoint accepts.
async function listAnthropicSlugs(): Promise<string[]> {
  const res = await fetch('https://openrouter.ai/api/v1/models');
  const body = (await res.json()) as { data?: { id: string }[] };
  return (body.data ?? []).map((m) => m.id).filter((id) => id.startsWith('anthropic/claude'));
}

async function accepts(model: string): Promise<string | null> {
  try {
    await client.messages.create({ model, max_tokens: 16, messages: [{ role: 'user', content: 'Reply with OK.' }] });
    return null;
  } catch (e) {
    return errText(e);
  }
}

async function pickModel(label: string, envVar: string, family: string, slugs: string[]): Promise<string | null> {
  const fromEnv = process.env[envVar];
  const candidates = [
    ...(fromEnv ? [fromEnv] : []),
    ...slugs.filter((s) => s.includes(family)).sort().reverse().slice(0, 3),
    family === 'haiku' ? 'claude-haiku-5-5' : 'claude-sonnet-5-5',
  ];
  for (const model of [...new Set(candidates)]) {
    const err = await accepts(model);
    if (err === null) {
      record(`${label} model id accepted`, true, model);
      return model;
    }
    console.log(`      ${model} rejected: ${err}`);
  }
  record(`${label} model id accepted`, false, `none of ${candidates.join(', ')}`);
  return null;
}

// 2. Streaming first-token latency (voice path, QA-10 target: 1.2 s median turn reply).
async function streamOnce(model: string, effort: boolean): Promise<{ firstEvent: number; firstText: number; total: number }> {
  const t0 = performance.now();
  let firstEvent = NaN;
  let firstText = NaN;
  const stream = client.messages.stream({
    model,
    max_tokens: 200,
    ...(effort ? { output_config: { effort: 'low' as const } } : {}),
    system: 'You are a phone assistant. Answer in one short spoken sentence.',
    messages: [{ role: 'user', content: 'Which database column does the migration drop?' }],
  });
  for await (const event of stream) {
    if (event.type === 'content_block_delta') {
      if (Number.isNaN(firstEvent)) firstEvent = performance.now() - t0;
      if (event.delta.type === 'text_delta' && Number.isNaN(firstText)) firstText = performance.now() - t0;
    }
  }
  await stream.finalMessage();
  return { firstEvent, firstText, total: performance.now() - t0 };
}

async function latency(model: string): Promise<void> {
  let effort = true;
  try {
    await streamOnce(model, true);
  } catch (e) {
    console.log(`      output_config.effort rejected (${errText(e)}); measuring without it`);
    effort = false;
  }
  const firstText: number[] = [];
  const totals: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    try {
      const r = await streamOnce(model, effort);
      firstText.push(r.firstText);
      totals.push(r.total);
    } catch (e) {
      record('streaming run', false, errText(e));
      return;
    }
  }
  const p50 = percentile(firstText, 50);
  record(
    `streaming first text token, ${String(RUNS)} runs from ${REGION}${effort ? ', effort low' : ''}`,
    p50 <= 800,
    `p50 ${ms(p50)}, p90 ${ms(percentile(firstText, 90))}, max ${ms(Math.max(...firstText))}; full reply p50 ${ms(percentile(totals, 50))} (pass if p50 <= 800 ms, leaving room for TTS inside 1.2 s)`,
  );
}

// 3. Streaming with a client tool shaped like the voice agent's `speak`.
async function toolUse(model: string): Promise<void> {
  try {
    const stream = client.messages.stream({
      model,
      max_tokens: 400,
      tools: [
        {
          name: 'speak',
          description: 'Say something to the caller. Every segment cites claim ids.',
          input_schema: {
            type: 'object',
            properties: {
              segments: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: { say: { type: 'string' }, claims: { type: 'array', items: { type: 'string' } } },
                  required: ['say', 'claims'],
                },
              },
            },
            required: ['segments'],
          },
        },
      ],
      system: 'Claims: c1 = "Three queries still read users.legacy_id." Always reply by calling the speak tool.',
      messages: [{ role: 'user', content: 'Is anything still using that column?' }],
    });
    const msg = await stream.finalMessage();
    const call = msg.content.find((b) => b.type === 'tool_use');
    const ok = msg.stop_reason === 'tool_use' && call !== undefined && call.name === 'speak';
    record('streaming tool use (speak)', ok, `stop_reason=${String(msg.stop_reason)}; input=${JSON.stringify(call?.input ?? null).slice(0, 160)}`);
  } catch (e) {
    record('streaming tool use (speak)', false, errText(e));
  }
}

// 4. Prompt caching on a long, frozen system prompt.
async function caching(model: string): Promise<void> {
  const block = 'Decision packet evidence: the migration 0042 drops users.legacy_id; queries in export.ts, billing.ts and audit.ts read it. ';
  const system = block.repeat(400); // well above any minimum cacheable prefix
  const call = () =>
    client.messages.create({
      model,
      max_tokens: 16,
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: 'Reply with OK.' }],
    });
  try {
    const first = await call();
    const second = await call();
    const read = second.usage.cache_read_input_tokens ?? 0;
    record(
      'prompt caching',
      read > 0,
      `first: created ${String(first.usage.cache_creation_input_tokens ?? 0)}, second: read ${String(read)}, uncached input ${String(second.usage.input_tokens)}`,
    );
  } catch (e) {
    record('prompt caching', false, errText(e));
  }
}

console.log(`Spike S6 (messages) via ${baseURL}, region label "${REGION}", ${String(RUNS)} latency runs\n`);
let slugs: string[] = [];
try {
  slugs = await listAnthropicSlugs();
  console.log(`OpenRouter lists ${String(slugs.length)} Claude models, e.g. ${slugs.slice(0, 6).join(', ')}\n`);
} catch (e) {
  console.log(`Could not list models: ${errText(e)}\n`);
}

// Free-credit budget: Haiku only. Synthesis uses the same model unless YOURCALL_SYNTH_MODEL says otherwise.
const voiceModel = await pickModel('voice (haiku)', 'YOURCALL_VOICE_MODEL', 'haiku', slugs);
const synthModel = process.env.YOURCALL_SYNTH_MODEL ?? voiceModel;
if (voiceModel !== null) {
  await latency(voiceModel);
  await toolUse(voiceModel);
  await caching(voiceModel);
}

mkdirSync('results', { recursive: true });
const file = `results/messages-${REGION}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
writeFileSync(file, JSON.stringify({ region: REGION, runs: RUNS, voiceModel, synthModel, checks }, null, 2));
const failed = checks.filter((c) => !c.pass).length;
console.log(`\n${String(checks.length - failed)}/${String(checks.length)} checks passed. Results: spikes/s6-openrouter/${file}`);
process.exit(failed === 0 ? 0 : 1);
