// Prints Claude's side of the newest S5 transcript, compactly.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('./results/', import.meta.url));
const newest = readdirSync(dir)
  .filter((f) => f.startsWith('transcript-'))
  .map((f) => join(dir, f))
  .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
if (newest === undefined) process.exit(1);

type Block = { type: string; text?: string; name?: string; content?: unknown };
type Msg = { type: string; subtype?: string; message?: { content?: Block[] | string }; result?: string; total_cost_usd?: number };
const skip = new Set(['thinking_tokens', 'commands_changed', 'init']);
for (const m of JSON.parse(readFileSync(newest, 'utf8')) as Msg[]) {
  if (m.type === 'rate_limit_event' || (m.type === 'system' && skip.has(m.subtype ?? ''))) continue;
  let s: string;
  const c = m.message?.content;
  if (Array.isArray(c)) {
    s = c
      .map((b) =>
        b.type === 'text' ? `text: ${b.text ?? ''}` : b.type === 'tool_use' ? `tool_use ${b.name ?? ''}` : b.type === 'tool_result' ? `tool_result: ${JSON.stringify(b.content).slice(0, 240)}` : b.type,
      )
      .join(' | ');
  } else if (m.type === 'result') {
    s = `result ${m.subtype ?? ''}: ${String(m.result).slice(0, 200)} (cost USD ${String(m.total_cost_usd)})`;
  } else {
    s = JSON.stringify(m).slice(0, 280);
  }
  console.log(`${m.type}${m.subtype ? '/' + m.subtype : ''}: ${s}`);
}
