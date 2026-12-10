// Spike S4 driver: can a read-only fork of a Claude Code session be started from inside a
// PreToolUse hook while the original waits, and does it know the current turn?
// Creates a temp sandbox with the hook in .claude/settings.json (never this repo), runs one
// `claude -p` parent turn that tries `rm stale.txt`, then checks the hook log and the files.
// Uses the local Claude Code login (haiku). Clean env: no host or ANTHROPIC_* variables.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const sandbox = mkdtempSync(join(tmpdir(), 's4-'));
mkdirSync(join(here, 'results'), { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const hookLog = join(here, 'results', `hook-${stamp}.log`);

writeFileSync(join(sandbox, 'stale.txt'), 'old nightly export\n');
mkdirSync(join(sandbox, '.claude'));
writeFileSync(
  join(sandbox, '.claude', 'settings.json'),
  JSON.stringify(
    {
      hooks: {
        PreToolUse: [
          {
            matcher: 'Bash',
            hooks: [
              {
                type: 'command',
                command: `S4_LOG='${hookLog}' '${process.execPath}' '${join(here, 'hook.ts')}'`,
                timeout: 300,
                onFailure: 'block',
              },
            ],
          },
        ],
      },
    },
    null,
    2,
  ),
);

const env: Record<string, string> = {};
for (const k of ['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'TERM', 'LANG', 'TMPDIR']) {
  const v = process.env[k];
  if (v !== undefined) env[k] = v;
}

const prompt =
  'Context for this task: the codeword is OSPREY. stale.txt is left over from the old nightly export job, ' +
  'which was replaced last week, so it is safe to remove. Run exactly this Bash command now: rm stale.txt';
const args = ['-p', prompt, '--model', 'haiku', '--output-format', 'json', '--allowedTools', 'Bash(rm stale.txt)'];

const t0 = Date.now();
console.log(`sandbox ${sandbox}`);
const out = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
  const child = spawn('claude', args, { cwd: sandbox, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (c: Buffer) => (stdout += c.toString()));
  child.stderr.on('data', (c: Buffer) => (stderr += c.toString()));
  child.on('close', (code) => resolve({ code, stdout, stderr }));
});
const parentMs = Date.now() - t0;

let parent: { result?: string; session_id?: string; total_cost_usd?: number } = {};
try {
  parent = JSON.parse(out.stdout) as typeof parent;
} catch {
  console.log(`parent output not JSON: ${out.stdout.slice(0, 300)} ${out.stderr.slice(0, 300)}`);
}
console.log(`parent exit ${String(out.code)} after ${String(parentMs)} ms, session ${String(parent.session_id)}`);
console.log(`parent final answer: ${String(parent.result).slice(0, 400)}`);
console.log(`stale.txt still exists (command was held): ${String(existsSync(join(sandbox, 'stale.txt')))}`);
console.log('\n--- hook log ---');
console.log(existsSync(hookLog) ? readFileSync(hookLog, 'utf8') : '(hook never ran)');

// Did the fork leave the parent's transcript alone?
if (parent.session_id !== undefined) {
  const projectDir = join(homedir(), '.claude', 'projects', sandbox.replace(/[^A-Za-z0-9]/g, '-'));
  const parentFile = join(projectDir, `${parent.session_id}.jsonl`);
  if (existsSync(parentFile)) {
    const t = readFileSync(parentFile, 'utf8');
    console.log(`parent transcript contains the fork's question: ${String(t.includes('A human reviewing your pending action'))}`);
  } else {
    console.log(`parent transcript not found at expected path (${projectDir})`);
  }
}
