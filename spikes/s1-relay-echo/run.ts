// Spikes S1-S3 (Phase 0): one real Conversation Relay call through ngrok.
//   S1: does the call reach our local WebSocket, and how long from pickup to first audio?
//       Also: is the WebSocket handshake signed (X-Twilio-Signature), and over which URL? (ADR-14 step 2)
//   S2: with reportInputDuringAgentSpeech "none", does speech that interrupts the agent still arrive as a prompt?
//   S3: does a `config` message change interruptible / reportInputDuringAgentSpeech mid-call?
// Usage: start `ngrok http 8080` first, then `node run.ts`. Places ONE call to S1_TO_NUMBER, capped at 4 minutes.
// Never logs the auth token, the call token or full phone numbers.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import { parseEnv } from 'node:util';
import twilio from 'twilio';
import { WebSocketServer, type WebSocket } from 'ws';

const PORT = 8080;

// --- env: Twilio values come from the repo-root .env only (same rule as S6) ---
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
const mask = (n: string): string => (n.length > 4 ? `${n.slice(0, 3)}…${n.slice(-2)}` : '…');

// --- ngrok public URL from its local API ---
const tunnels = (await (await fetch('http://127.0.0.1:4040/api/tunnels')).json()) as { tunnels: { public_url: string }[] };
const httpsUrl = tunnels.tunnels.map((t) => t.public_url).find((u) => u.startsWith('https://'));
if (httpsUrl === undefined) {
  console.error('ngrok is not running (no https tunnel at 127.0.0.1:4040). Start: ngrok http 8080');
  process.exit(2);
}
const host = new URL(httpsUrl).host;
const wssUrl = `wss://${host}/relay`;

// --- timeline ---
const t0 = performance.now();
const events: { t: number; what: string }[] = [];
const mark = (what: string): void => {
  const t = Math.round(performance.now() - t0);
  events.push({ t, what });
  console.log(`${String(t).padStart(7)} ms  ${what}`);
};
const firstAt = (prefix: string): number | undefined => events.find((e) => e.what.startsWith(prefix))?.t;

// --- HTTP: status callbacks (signature-checked) ---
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

// --- WebSocket: the Relay session ---
const wss = new WebSocketServer({ noServer: true });
let handshake = 'no WebSocket connection';
server.on('upgrade', (req, socket, head) => {
  const sig = req.headers['x-twilio-signature'];
  const path = req.url ?? '/relay';
  if (typeof sig !== 'string') {
    handshake = 'no X-Twilio-Signature header on the WebSocket upgrade';
  } else {
    const forms = [`wss://${host}${path}`, `wss://${host}${path}/`, `https://${host}${path}`];
    const ok = forms.filter((u) => twilio.validateRequest(authToken, sig, u, {}));
    handshake = ok.length > 0 ? `signed; validates over ${ok.join(' and ')}` : `signed, but none of ${forms.join(', ')} validated`;
  }
  mark(`WebSocket upgrade (${handshake})`);
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req);
  });
});

const LONG =
  'This is a long sentence for the barge-in test. Please start talking over me now and say the word banana. ' +
  'I will keep reading so there is plenty of time to interrupt. One, two, three, four, five, six, seven, eight, nine, ten. ' +
  'Eleven, twelve, thirteen, fourteen, fifteen, sixteen, seventeen, eighteen, nineteen, twenty.';

const say = (ws: WebSocket, text: string, label: string): void => {
  ws.send(JSON.stringify({ type: 'text', token: text, last: true }));
  mark(`sent text: ${label}`);
};

let longSpeaking = false;
let configSent = false;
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
      mark(`setup (from ${mask(String(m.from))} to ${mask(String(m.to))}, callStatus ${String(m.callStatus)}, customParameters ${JSON.stringify(m.customParameters)})`);
      say(ws, 'Echo test. Say something and I will repeat it. Press 5 for a long sentence you can talk over. Press 9 to change settings. Press 0 to hang up.', 'greeting');
    } else if (type === 'prompt') {
      mark(`prompt${longSpeaking ? ' (during/after long sentence)' : ''}: "${String(m.voicePrompt)}" last=${String(m.last)}`);
      if (m.last === true) say(ws, `You said: ${String(m.voicePrompt)}`, 'echo');
      longSpeaking = false;
    } else if (type === 'dtmf') {
      const d = String(m.digit);
      mark(`dtmf ${d}${longSpeaking ? ' (during long sentence)' : ''}`);
      if (d === '5') {
        longSpeaking = true;
        say(ws, LONG, 'long sentence (S2: talk over it)');
      } else if (d === '9') {
        configSent = true;
        ws.send(JSON.stringify({ type: 'config', session: { interruptible: 'dtmf', reportInputDuringAgentSpeech: 'dtmf' } }));
        mark('sent config: interruptible=dtmf, reportInputDuringAgentSpeech=dtmf (S3)');
        say(ws, 'Settings changed. Press 5 and try talking over me again; speech should no longer cut me off.', 'after config');
      } else if (d === '0') {
        ws.send(JSON.stringify({ type: 'end', handoffData: JSON.stringify({ reason: 'spike done' }) }));
        mark('sent end');
      } else {
        say(ws, `You pressed ${d}`, 'dtmf echo');
      }
    } else if (type === 'interrupt') {
      mark(`interrupt: heard "${String(m.utteranceUntilInterrupt).slice(0, 60)}…" after ${String(m.durationUntilInterruptMs)} ms${configSent ? ' (after config)' : ''}`);
    } else {
      mark(`${type}: ${JSON.stringify(m).slice(0, 200)}`);
    }
  });
  ws.on('close', (code) => mark(`WebSocket closed (${String(code)})`));
});

server.listen(PORT);

// --- place the call ---
const twiml =
  `<Response><Connect><ConversationRelay url="${wssUrl}" dtmfDetection="true" interruptible="any" reportInputDuringAgentSpeech="none">` +
  `<Parameter name="spike" value="s1"/></ConversationRelay></Connect></Response>`;
const client = twilio(accountSid, authToken);
mark(`creating call ${mask(from)} -> ${mask(to)} via ${host}`);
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

// --- summary ---
const answered = firstAt('status in-progress');
const setup = firstAt('setup');
const greeting = firstAt('sent text: greeting');
const summary = {
  ringing_after_create_ms: firstAt('status ringing'),
  answered_after_create_ms: answered,
  setup_after_answer_ms: answered !== undefined && setup !== undefined ? setup - answered : undefined,
  greeting_sent_after_answer_ms: answered !== undefined && greeting !== undefined ? greeting - answered : undefined,
  websocket_handshake: handshake,
  s2_interrupts: events.filter((e) => e.what.startsWith('interrupt')).length,
  s3_config_sent: configSent,
  errors: events.filter((e) => e.what.startsWith('error')).map((e) => e.what),
};
console.log('\nSummary:', JSON.stringify(summary, null, 2));
mkdirSync('results', { recursive: true });
writeFileSync(`results/call-${new Date().toISOString().replace(/[:.]/g, '-')}.json`, JSON.stringify({ summary, events }, null, 2));
server.close();
process.exit(0);
