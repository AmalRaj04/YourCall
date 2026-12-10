// Spike S5 driver: does the installed Claude Code accept a task result from an MCP server?
// Runs `claude -p --input-format stream-json` (one-shot -p does not get MCP tasks, per the docs)
// with CLAUDE_AUTO_BACKGROUND_TASKS=1, in a temp dir, with only the spike server and one allowed tool.
// Uses the local Claude Code login (no API key, no OpenRouter). Clean env: no host or ANTHROPIC_* variables.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const workdir = mkdtempSync(join(tmpdir(), 's5-'));
mkdirSync(join(here, 'results'), { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const serverLog = join(here, 'results', `server-${stamp}.log`);
const DELAY_MS = process.env.S5_DELAY_MS ?? '20000';

const mcpConfig = join(workdir, 'mcp.json');
writeFileSync(
  mcpConfig,
  JSON.stringify({
    mcpServers: {
      yourcall: { command: process.execPath, args: [join(here, 'server.ts')], env: { S5_LOG: serverLog, S5_DELAY_MS: DELAY_MS } },
    },
  }),
);

const env: Record<string, string> = { CLAUDE_AUTO_BACKGROUND_TASKS: '1' };
for (const k of ['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'TERM', 'LANG', 'TMPDIR']) {
  const v = process.env[k];
  if (v !== undefined) env[k] = v;
}

const args = [
  '-p',
  '--input-format', 'stream-json',
  '--output-format', 'stream-json',
  '--verbose',
  '--model', 'haiku',
  '--no-session-persistence',
  '--mcp-config', mcpConfig,
  '--strict-mcp-config',
  '--allowedTools', 'mcp__yourcall__ask_human_probe',
  '--disallowedTools', 'Bash,Write,Edit,NotebookEdit,WebFetch,WebSearch',
];

const t0 = Date.now();
const mark = (what: string): void => console.log(`${String(Date.now() - t0).padStart(7)} ms  ${what}`);
mark(`starting claude in ${workdir} (task completes ${DELAY_MS} ms after creation)`);
const child = spawn('claude', args, { cwd: workdir, env, stdio: ['pipe', 'pipe', 'pipe'] });

const send = (text: string): void => {
  child.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } }) + '\n');
  mark(`sent user message: ${text.slice(0, 80)}`);
};

let heron = false;
let toolCalls = 0;
let turns = 0;
let buf = '';
const transcript: unknown[] = [];
child.stdout.on('data', (chunk: Buffer) => {
  buf += chunk.toString();
  let nl: number;
  while ((nl = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, nl).trim();
    buf = buf.slice(nl + 1);
    if (line === '') continue;
    let m: Record<string, unknown>;
    try {
      m = JSON.parse(line) as Record<string, unknown>;
    } catch {
      mark(`stdout (non-JSON): ${line.slice(0, 150)}`);
      continue;
    }
    transcript.push(m);
    const type = String(m.type);
    const sub = m.subtype === undefined ? '' : `/${String(m.subtype)}`;
    const text = JSON.stringify(m);
    if (type === 'system' && sub === '/init') {
      const servers = (m.mcp_servers ?? []) as { name: string; status: string }[];
      mark(`init: mcp servers ${JSON.stringify(servers)}; tools incl. probe: ${String(((m.tools ?? []) as string[]).includes('mcp__yourcall__ask_human_probe'))}`);
      continue;
    }
    if (text.includes('ask_human_probe') && type === 'assistant') toolCalls++;
    if (/HERON/.test(text) && (type === 'assistant' || type === 'result')) heron = true;
    if (type === 'result') turns++;
    const summary = text.length > 260 ? `${text.slice(0, 260)}…` : text;
    mark(`${type}${sub}: ${summary}`);
    if (heron && type === 'result') {
      mark('HERON seen in a final answer: closing input');
      child.stdin.end();
    }
  }
});
child.stderr.on('data', (c: Buffer) => mark(`stderr: ${c.toString().trim().slice(0, 300)}`));

send('Use the ask_human_probe tool to ask the human for the codeword. It may take a while; when the human answer arrives, reply with exactly CODEWORD=<the codeword>.');

const LIMIT_MS = Number(DELAY_MS) + 120_000;
const timer = setTimeout(() => {
  mark(`no HERON after ${String(LIMIT_MS)} ms: closing input`);
  child.stdin.end();
}, LIMIT_MS);

const code = await new Promise<number | null>((resolve) => child.on('close', resolve));
clearTimeout(timer);
mark(`claude exited (${String(code)})`);
writeFileSync(join(here, 'results', `transcript-${stamp}.json`), JSON.stringify(transcript, null, 2));
console.log('\n--- server log ---');
console.log(existsSync(serverLog) ? readFileSync(serverLog, 'utf8') : '(none)');
console.log(`Summary: tool calls seen ${String(toolCalls)}, turns ${String(turns)}, task result reached Claude (HERON): ${String(heron)}`);
process.exit(heron ? 0 : 1);
