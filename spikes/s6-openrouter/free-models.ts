// Lists OpenRouter models that are currently free (prompt and completion price 0) and support tools.
// Public endpoint, no key sent.
const res = await fetch('https://openrouter.ai/api/v1/models');
const body = (await res.json()) as {
  data: { id: string; context_length?: number; pricing: { prompt: string; completion: string }; supported_parameters?: string[] }[];
};
const free = body.data.filter((m) => Number(m.pricing.prompt) === 0 && Number(m.pricing.completion) === 0);
console.log(`${String(free.length)} free models; with tool calling:`);
for (const m of free.filter((x) => (x.supported_parameters ?? []).includes('tools'))) {
  console.log(`  ${m.id.padEnd(55)} context ${String(m.context_length ?? '?')}`);
}
