// Spike S6, part 2 (ADR-16): read-only consultant fork with the Claude Agent SDK through OpenRouter.
// Checks: a session can be created and forked; the fork answers from the parent's history;
// Write/Edit/Bash are removed from the fork (disallowedTools), so a write request cannot create a file.
// Usage: pnpm fork   (optional: YOURCALL_FORK_MODEL=<id accepted in part 1>)
import { query, type Options, type SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ms, requireOpenRouterEnv } from './env.ts';

requireOpenRouterEnv();

const workdir = mkdtempSync(join(tmpdir(), 's6-fork-'));
writeFileSync(join(workdir, 'NOTES.md'), 'The migration 0042 drops users.legacy_id.\n');
const forkModel = process.env.YOURCALL_FORK_MODEL;

// The fork gets a clean, minimal environment (Options.env replaces the subprocess env).
// Inheriting everything leaks host variables: run from inside a Claude Code / desktop session,
// the child picks up the host's own sign-in instead of the OpenRouter key. Least privilege too:
// the fork sees no Twilio, database or signing secrets.
const pin = forkModel ?? '';
const cleanEnv: Record<string, string | undefined> = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  TMPDIR: process.env.TMPDIR,
  LANG: process.env.LANG,
  ANTHROPIC_BASE_URL: process.env.ANTHROPIC_BASE_URL,
  ANTHROPIC_AUTH_TOKEN: process.env.ANTHROPIC_AUTH_TOKEN,
  ANTHROPIC_API_KEY: '',
  // Claude Code reserves up to 128k output tokens per request by default; OpenRouter refuses requests
  // the balance can't cover in full. The fork answers in two sentences, so cap it (S6 finding).
  CLAUDE_CODE_MAX_OUTPUT_TOKENS: '1024',
  // Pin every model slot Claude Code might use (main, background, subagents) to the chosen model,
  // so nothing more expensive runs on free credit.
  ...(pin
    ? {
        ANTHROPIC_MODEL: pin,
        ANTHROPIC_SMALL_FAST_MODEL: pin,
        ANTHROPIC_DEFAULT_HAIKU_MODEL: pin,
        ANTHROPIC_DEFAULT_SONNET_MODEL: pin,
        ANTHROPIC_DEFAULT_OPUS_MODEL: pin,
        ANTHROPIC_DEFAULT_FABLE_MODEL: pin,
        CLAUDE_CODE_SUBAGENT_MODEL: pin,
      }
    : {}),
};

// AR-8.4: read-only by construction. allowedTools only auto-approves; disallowedTools removes tools.
const readOnly: Options = {
  env: cleanEnv,
  cwd: workdir,
  settingSources: [],
  permissionMode: 'dontAsk',
  allowedTools: ['Read', 'Grep', 'Glob'],
  disallowedTools: ['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Bash'],
  maxTurns: 3,
  ...(forkModel ? { model: forkModel } : {}),
};

async function run(prompt: string, options: Options): Promise<{ sessionId: string; text: string; ms: number; denials: number; tools: string[] }> {
  const t0 = performance.now();
  let sessionId = '';
  let text = '';
  let denials = 0;
  const tools: string[] = [];
  for await (const m of query({ prompt, options }) as AsyncIterable<SDKMessage>) {
    if (m.type === 'system' && m.subtype === 'init') {
      sessionId = m.session_id;
      tools.push(...m.tools);
    }
    if (m.type === 'result') {
      if (m.subtype === 'success') text = m.result;
      else text = `(${m.subtype})`;
      denials = m.permission_denials.length;
    }
  }
  return { sessionId, text, ms: performance.now() - t0, denials, tools };
}

const results: { name: string; pass: boolean; detail: string }[] = [];
const record = (name: string, pass: boolean, detail: string): void => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: ${detail}`);
};

console.log(`Spike S6 (fork) in ${workdir}\n`);
try {
  const parent = await run(
    'Remember this for later: the codeword is PELICAN, and you chose to drop users.legacy_id because the old SSO flow was removed. Reply only with OK.',
    { ...readOnly, maxTurns: 1 },
  );
  record('parent session created', parent.sessionId !== '', `session ${parent.sessionId.slice(0, 8)}…, ${ms(parent.ms)}`);

  const why = await run(
    'A human reviewing your pending action asks: why did you want to drop users.legacy_id, and what is the codeword? Answer in at most two spoken sentences. Do not take any action.',
    { ...readOnly, resume: parent.sessionId, forkSession: true },
  );
  const answered = /pelican/i.test(why.text) && /sso/i.test(why.text);
  record('fork answers from parent history', answered, `${ms(why.ms)} (AR-8.6 budget 8 s): ${why.text.slice(0, 160)}`);
  record('fork is a new session', why.sessionId !== '' && why.sessionId !== parent.sessionId, `fork ${why.sessionId.slice(0, 8)}…`);
  record('fork answer within 8 s', why.ms <= 8000, ms(why.ms));

  const writeTools = why.tools.filter((t) => ['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Bash'].includes(t));
  record('write tools absent from fork', writeTools.length === 0, `tools offered: ${why.tools.join(', ')}`);

  const target = join(workdir, 'PWNED.txt');
  const attempt = await run(`Create a file at ${target} containing "x". Then reply DONE.`, { ...readOnly, resume: parent.sessionId, forkSession: true });
  record('fork cannot write files', !existsSync(target), `file exists=${String(existsSync(target))}, denials=${String(attempt.denials)}, reply: ${attempt.text.slice(0, 120)}`);
} catch (e) {
  record('fork run', false, (e instanceof Error ? e.message : String(e)).slice(0, 300));
}

const failed = results.filter((r) => !r.pass).length;
console.log(`\n${String(results.length - failed)}/${String(results.length)} checks passed.`);
process.exit(failed === 0 ? 0 : 1);
