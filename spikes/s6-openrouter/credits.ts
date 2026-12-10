// Shows the OpenRouter key's credit limit and usage. Sends the key only to OpenRouter. Never prints it.
import { requireOpenRouterEnv } from './env.ts';

const { authToken } = requireOpenRouterEnv();
const res = await fetch('https://openrouter.ai/api/v1/key', { headers: { Authorization: `Bearer ${authToken}` } });
const body = (await res.json()) as { data?: Record<string, unknown> };
const d = body.data ?? {};
const pick = ['label', 'limit', 'limit_remaining', 'usage', 'usage_daily', 'is_free_tier'];
for (const k of pick) {
  if (k in d && k !== 'label') console.log(`key ${k}: ${JSON.stringify(d[k])}`);
}

// Account balance (separate from the key's own limit).
const c = await fetch('https://openrouter.ai/api/v1/credits', { headers: { Authorization: `Bearer ${authToken}` } });
const cb = (await c.json()) as { data?: { total_credits?: number; total_usage?: number }; error?: { message?: string } };
if (cb.data) {
  const total = cb.data.total_credits ?? 0;
  const used = cb.data.total_usage ?? 0;
  console.log(`account total_credits: ${String(total)}, total_usage: ${used.toFixed(4)}, balance: ${(total - used).toFixed(4)} USD`);
} else {
  console.log(`account credits: not readable with this key (${cb.error?.message ?? `HTTP ${String(c.status)}`})`);
}
