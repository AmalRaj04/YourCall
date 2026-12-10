// Shared env checks for spike S6. Never prints secret values.
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const LLM_KEYS = ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY'] as const;

// The three LLM variables come from the repo-root .env ONLY. A value inherited from the shell
// (for example from a Claude Code session) must never win, or a token meant for one service
// could be sent to another. Node's --env-file does not override existing variables, so do it here.
function loadLlmEnvFromFile(): void {
  const file = new URL('../../.env', import.meta.url);
  const parsed = existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {};
  for (const key of LLM_KEYS) {
    const value = parsed[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  // Everything else in .env (model ids, S6_* options) fills in only where the shell left it unset.
  for (const [key, value] of Object.entries(parsed)) {
    if (!(LLM_KEYS as readonly string[]).includes(key) && process.env[key] === undefined) process.env[key] = value;
  }
}

export function requireOpenRouterEnv(): { baseURL: string; authToken: string } {
  loadLlmEnvFromFile();
  const baseURL = process.env.ANTHROPIC_BASE_URL ?? '';
  const authToken = process.env.ANTHROPIC_AUTH_TOKEN ?? '';
  const apiKey = process.env.ANTHROPIC_API_KEY ?? '';

  const problems: string[] = [];
  if (baseURL !== 'https://openrouter.ai/api') {
    problems.push(`ANTHROPIC_BASE_URL must be exactly https://openrouter.ai/api (no /v1). Got: ${baseURL === '' ? '(unset)' : baseURL}`);
  }
  if (authToken === '' || authToken === 'replace-me') {
    problems.push('ANTHROPIC_AUTH_TOKEN must hold your OpenRouter key.');
  }
  if (apiKey !== '') {
    problems.push('ANTHROPIC_API_KEY must be set to an empty string (ANTHROPIC_API_KEY=).');
  }
  if (problems.length > 0) {
    console.error('Spike S6 cannot run. Fix these lines in the repo-root .env:\n- ' + problems.join('\n- '));
    process.exit(2);
  }
  return { baseURL, authToken };
}

export function ms(n: number): string {
  return `${Math.round(n)} ms`;
}

export function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx] ?? NaN;
}
