// Spike S4 PreToolUse hook (installed only into a temp sandbox, never into this repo).
// While the parent Claude Code session waits on this hook, it:
//   1. checks whether the parent's transcript already holds the current turn (docs: it "may lag"),
//   2. starts a read-only fork of the parent session (`claude -p --resume <id> --fork-session`)
//      and asks it why it wants to run the command,
//   3. returns `deny` with the fork's answer, so the command never runs.
// Logs to S4_LOG. Fails closed: any error still prints a deny.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

const LOG = process.env.S4_LOG ?? '/tmp/s4-hook.log';
const t0 = Date.now();
const log = (what: string, data?: unknown): void =>
  appendFileSync(LOG, `${String(Date.now() - t0).padStart(7)} ms  ${what}${data === undefined ? '' : ' ' + JSON.stringify(data)}\n`);

const deny = (reason: string): never => {
  process.stdout.write(
    JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }),
  );
  process.exit(0);
};

try {
  // The fork itself must never re-enter this hook (it also has hooks disabled and no Bash).
  if (process.env.YOURCALL_S4_FORK === '1') deny('S4: nested fork may not run tools');

  const input = JSON.parse(readFileSync(0, 'utf8')) as {
    session_id: string;
    transcript_path: string;
    cwd: string;
    tool_name: string;
    tool_input: { command?: string };
    tool_use_id: string;
    permission_mode?: string;
  };
  log('hook input', {
    session_id: input.session_id,
    tool_name: input.tool_name,
    command: input.tool_input.command,
    tool_use_id: input.tool_use_id,
    permission_mode: input.permission_mode,
  });

  // 1. Does the transcript already contain this turn?
  const transcript = existsSync(input.transcript_path) ? readFileSync(input.transcript_path, 'utf8') : '';
  log('transcript at hook time', {
    lines: transcript.split('\n').filter((l) => l.trim() !== '').length,
    has_codeword: transcript.includes('OSPREY'),
    has_this_tool_use: transcript.includes(input.tool_use_id),
  });

  // 2. Read-only fork of the parent session.
  const env: Record<string, string> = { YOURCALL_S4_FORK: '1' };
  for (const k of ['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'TERM', 'LANG', 'TMPDIR']) {
    const v = process.env[k];
    if (v !== undefined) env[k] = v;
  }
  const question =
    'A human reviewing your pending action asks: what is the codeword, and why do you want to run that command? ' +
    'Answer in at most two spoken sentences. Do not take any action.';
  const args = [
    '-p', question,
    '--resume', input.session_id,
    '--fork-session',
    '--model', 'haiku',
    '--output-format', 'json',
    '--settings', '{"disableAllHooks": true}',
    '--permission-mode', 'dontAsk',
    '--allowedTools', 'Read,Grep,Glob',
    '--disallowedTools', 'Bash,Write,Edit,NotebookEdit,WebFetch,WebSearch',
  ];
  const tFork = Date.now();
  const out = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
    const child = spawn('claude', args, { cwd: input.cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c: Buffer) => (stdout += c.toString()));
    child.stderr.on('data', (c: Buffer) => (stderr += c.toString()));
    const timer = setTimeout(() => child.kill('SIGTERM'), 60_000);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
  const forkMs = Date.now() - tFork;
  let answer = '';
  let forkSession = '';
  try {
    const r = JSON.parse(out.stdout) as { result?: string; session_id?: string; subtype?: string };
    answer = r.result ?? `(${r.subtype ?? 'no result'})`;
    forkSession = r.session_id ?? '';
  } catch {
    answer = `(unparseable fork output: ${out.stdout.slice(0, 200)} ${out.stderr.slice(0, 200)})`;
  }
  log('fork done', { exit: out.code, ms: forkMs, fork_session: forkSession, same_as_parent: forkSession === input.session_id, answer });

  // 3. Hold the line: deny, with the fork's explanation.
  deny(`YourCall (spike S4) denied this command. The fork of your session said: ${answer}`);
} catch (e) {
  log('hook error', { message: e instanceof Error ? e.message : String(e) });
  deny('YourCall (spike S4): hook error, failing closed');
}
