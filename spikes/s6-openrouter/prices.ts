// Lists OpenRouter's Claude model ids with per-million-token prices (public endpoint, no key sent).
const res = await fetch('https://openrouter.ai/api/v1/models');
const body = (await res.json()) as { data: { id: string; pricing: { prompt: string; completion: string } }[] };
const perMillion = (s: string): string => (Number(s) * 1e6).toFixed(2);
for (const m of body.data.filter((x) => x.id.startsWith('anthropic/claude'))) {
  console.log(`${m.id.padEnd(40)} in ${perMillion(m.pricing.prompt)} USD/M   out ${perMillion(m.pricing.completion)} USD/M`);
}
