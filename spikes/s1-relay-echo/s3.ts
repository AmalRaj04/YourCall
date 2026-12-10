// Spike S3 retest: does a mid-call `config` change reportInputDuringAgentSpeech?
// The agent's speech is never cut off in this test (interruptible "none"); only reporting changes.
//   Round 1: config reportInputDuringAgentSpeech="speech" -> say APPLE at "three", press 7 at "ten".
//            Expect: APPLE arrives as a prompt WHILE the countdown plays; the 7 does not arrive.
//   Round 2: config reportInputDuringAgentSpeech="dtmf" (the read-back setting) -> say MANGO at "three", press 7 at "ten".
//            Expect: the 7 arrives while the countdown plays; MANGO does not arrive during it.
// Twilio confirms each applied config through an `info` / `configUpdated` message (events="config-updated").
// Usage: start `ngrok http 8080` first, then `node s3.ts`. One call, capped at 4 minutes.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import { parseEnv } from 'node:util';
import twilio from 'twilio';
import { WebSocketServer, type WebSocket } from 'ws';

const PORT = 8080;
const envFile = new URL('../../.env', import.meta.url);
const fileEnv = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};
const need = (k: string): string => {
  const v = fileEnv[k];
  if (v === undefined || v === '' || v === 'replace-me') {
    console.error(`Missing ${k} in the repo-root .env`);
    process.exit(2);
  }
  return v;
};
const accountSid = need('TWILIO_ACCOUNT_SID');
const authToken = need('TWILIO_AUTH_TOKEN');
const from = need('TWILIO_PHONE_NUMBER');
const to = need('S1_TO_NUMBER');

const tunnels = (await (await fetch('http://127.0.0.1:4040/api/tunnels')).json()) as { tunnels: { public_url: string }[] };
const httpsUrl = tunnels.tunnels.map((t) => t.public_url).find((u) => u.startsWith('https://'));
if (httpsUrl === undefined) {
  console.error('ngrok is not running. Start: ngrok http 8080');
  process.exit(2);
}
const host = new URL(httpsUrl).host;

const t0 = performance.now();
const now = (): number => Math.round(performance.now() - t0);
type Ev = { t: number; round: number; sinceRoundMs: number | null; what: string };
const events: Ev[] = [];
let round = 0;
let roundStart: number | null = null;
const mark = (what: string): void => {
  const t = now();
  const since = roundStart === null ? null : t - roundStart;
  events.push({ t, round, sinceRoundMs: since, what });
  const rel = since === null ? '' : `  [round ${String(round)} +${(since / 1000).toFixed(1)} s]`;
  console.log(`${String(t).padStart(7)} ms${rel}  ${what}`);
};

const readBody = (req: IncomingMessage): Promise<string> =>
  new Promise((resolve) => {
    let s = '';
    req.on('data', (c: Buffer) => (s += c.toString()));
    req.on('end', () => resolve(s));
  });

let done: (() => void) | undefined;
const finished = new Promise<void>((r) => (done = r));
const server = createServer((req, res) => {
  void (async () => {
    if (req.method === 'POST' && req.url === '/status') {
      const params = Object.fromEntries(new URLSearchParams(await readBody(req)));
      const sig = req.headers['x-twilio-signature'];
      const valid = typeof sig === 'string' && twilio.validateRequest(authToken, sig, `${httpsUrl}/status`, params);
      mark(`status ${params.CallStatus ?? '?'} (signature ${valid ? 'valid' : 'INVALID'})`);
      res.writeHead(204).end();
      if (['completed', 'failed', 'busy', 'no-answer', 'canceled'].includes(params.CallStatus ?? '')) done?.();
      return;
    }
    res.writeHead(404).end();
  })();
});

const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  const sig = req.headers['x-twilio-signature'];
  const valid = typeof sig === 'string' && twilio.validateRequest(authToken, sig, `wss://${host}${req.url ?? '/relay'}`, {});
  if (!valid) {
    // ADR-14: an unsigned or badly signed socket never becomes a session.
    mark('WebSocket upgrade REJECTED (signature)');
    socket.destroy();
    return;
  }
  mark('WebSocket upgrade (signature valid)');
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

const numbers = 'One. Two. Three. Four. Five. Six. Seven. Eight. Nine. Ten. Eleven. Twelve. Thirteen. Fourteen. Fifteen. Sixteen. Seventeen. Eighteen. Nineteen. Twenty.';
const say = (ws: WebSocket, text: string, label: string): void => {
  ws.send(JSON.stringify({ type: 'text', token: text, last: true }));
  mark(`sent text: ${label}`);
};
const startRound = (ws: WebSocket, n: number, report: 'speech' | 'dtmf', word: string): void => {
  ws.send(JSON.stringify({ type: 'config', session: { interruptible: 'none', reportInputDuringAgentSpeech: report } }));
  round = n;
  roundStart = now();
  mark(`sent config: interruptible=none, reportInputDuringAgentSpeech=${report}`);
  say(ws, `Round ${String(n)}. Say ${word} when I reach three. Press seven when I reach ten. ${numbers} Round ${String(n)} finished.${n === 1 ? ' Press 2 for round two.' : ' Press 0 to hang up.'}`, `round ${String(n)} countdown (say ${word} at 3, press 7 at 10)`);
};

wss.on('connection', (ws) => {
  ws.on('message', (raw: Buffer) => {
    let m: Record<string, unknown>;
    try {
      m = JSON.parse(raw.toString()) as Record<string, unknown>;
    } catch {
      mark('non-JSON message');
      return;
    }
    const type = String(m.type);
    if (type === 'setup') {
      mark('setup');
      say(ws, 'Retest. Press 1 to start round one.', 'greeting');
    } else if (type === 'info') {
      mark(`info ${String(m.name)}: ${JSON.stringify(m.value)}`);
    } else if (type === 'prompt') {
      mark(`PROMPT "${String(m.voicePrompt)}" last=${String(m.last)}`);
    } else if (type === 'dtmf') {
      const d = String(m.digit);
      mark(`DTMF ${d}`);
      if (d === '1' && round === 0) startRound(ws, 1, 'speech', 'apple');
      else if (d === '2' && round === 1) startRound(ws, 2, 'dtmf', 'mango');
      else if (d === '0') {
        ws.send(JSON.stringify({ type: 'end', handoffData: JSON.stringify({ reason: 's3 retest done' }) }));
        mark('sent end');
      }
    } else {
      mark(`${type}: ${JSON.stringify(m).slice(0, 200)}`);
    }
  });
  ws.on('close', (code) => mark(`WebSocket closed (${String(code)})`));
});
server.listen(PORT);

const twiml =
  `<Response><Connect><ConversationRelay url="wss://${host}/relay" dtmfDetection="true" interruptible="none" ` +
  `reportInputDuringAgentSpeech="none" events="config-updated"/></Connect></Response>`;
const client = twilio(accountSid, authToken);
mark('creating call');
const call = await client.calls.create({
  to,
  from,
  twiml,
  timeLimit: 240,
  statusCallback: `${httpsUrl}/status`,
  statusCallbackEvent: ['initiated', 'ringing', 'answered', 'completed'],
  statusCallbackMethod: 'POST',
});
mark(`call created (${call.sid.slice(0, 6)}…)`);
const timeout = setTimeout(() => done?.(), 5 * 60 * 1000);
await finished;
clearTimeout(timeout);

const inRound = (n: number, prefix: string): Ev[] => events.filter((e) => e.round === n && e.what.startsWith(prefix));
const fmt = (evs: Ev[]): string[] => evs.map((e) => `+${((e.sinceRoundMs ?? 0) / 1000).toFixed(1)} s ${e.what}`);
const summary = {
  round1_speech_reported: { prompts: fmt(inRound(1, 'PROMPT')), dtmf: fmt(inRound(1, 'DTMF')), info: fmt(inRound(1, 'info')) },
  round2_dtmf_reported: { prompts: fmt(inRound(2, 'PROMPT')), dtmf: fmt(inRound(2, 'DTMF')), info: fmt(inRound(2, 'info')) },
  errors: events.filter((e) => e.what.startsWith('error')).map((e) => e.what),
};
console.log('\nSummary:', JSON.stringify(summary, null, 2));
mkdirSync('results', { recursive: true });
writeFileSync(`results/s3-${new Date().toISOString().replace(/[:.]/g, '-')}.json`, JSON.stringify({ summary, events }, null, 2));
server.close();
process.exit(0);
