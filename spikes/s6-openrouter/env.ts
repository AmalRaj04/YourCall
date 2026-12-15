// Shared env checks for spike S6. Never prints secret values.
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

// The repo-root .env names OpenRouter's values OPENROUTER_BASE_URL / OPENROUTER_API_KEY, so the
// Anthropic key (ANTHROPIC_API_KEY) can never be sent to OpenRouter by accident. This spike maps the
// OpenRouter values onto the ANTHROPIC_* variables the SDKs read, inside this process only, and
// always blanks ANTHROPIC_API_KEY. Values inherited from the shell (e.g. a Claude Code session) never win.
const OVERRIDDEN = ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'OPENROUTER_BASE_URL', 'OPENROUTER_API_KEY'];

function loadLlmEnvFromFile(): void {
  const file = new URL('../../.env', import.meta.url);
  const parsed = existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {};
  process.env.ANTHROPIC_BASE_URL = parsed.OPENROUTER_BASE_URL ?? '';
  process.env.ANTHROPIC_AUTH_TOKEN = parsed.OPENROUTER_API_KEY ?? '';
  process.env.ANTHROPIC_API_KEY = '';
  delete process.env.OPENROUTER_BASE_URL;
  delete process.env.OPENROUTER_API_KEY;
  // Everything else in .env (model ids, S6_* options) fills in only where the shell left it unset.
  for (const [key, value] of Object.entries(parsed)) {
    if (!OVERRIDDEN.includes(key) && process.env[key] === undefined) process.env[key] = value;
  }
}

export function requireOpenRouterEnv(): { baseURL: string; authToken: string } {
  loadLlmEnvFromFile();
  const baseURL = process.env.ANTHROPIC_BASE_URL ?? '';
  const authToken = process.env.ANTHROPIC_AUTH_TOKEN ?? '';

  const problems: string[] = [];
  if (baseURL !== 'https://openrouter.ai/api') {
    problems.push(`OPENROUTER_BASE_URL must be exactly https://openrouter.ai/api (no /v1). Got: ${baseURL === '' ? '(unset)' : baseURL}`);
  }
  if (!authToken.startsWith('sk-or-')) {
    problems.push('OPENROUTER_API_KEY must hold your OpenRouter key (it starts with sk-or-).');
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
