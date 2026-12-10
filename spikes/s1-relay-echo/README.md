# Spikes S1–S3: Conversation Relay echo call

Throwaway code. Not in the pnpm workspace, lint or CI. Findings go in `docs/spikes.md`.

Places **one** real call (capped at 4 minutes) from `TWILIO_PHONE_NUMBER` to `S1_TO_NUMBER`, both read from the repo-root `.env`.

```bash
ngrok http 8080                      # in another terminal
cd spikes/s1-relay-echo
pnpm --ignore-workspace install
node run.ts
```

On the call:

1. Listen for the greeting (S1: time from pickup to first audio).
2. Say a sentence; it is echoed back.
3. Press **5**, then talk over the long sentence and say "banana" (S2: does barge-in arrive as a prompt with `reportInputDuringAgentSpeech="none"`?).
4. Press **9** to send a `config` message, then press **5** again and talk over it (S3: does speech still cut in?).
5. Press **0** to hang up.

The script prints a timeline and writes `results/call-*.json` (gitignored).
