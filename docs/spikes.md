# YourCall — Spike findings (Phase 0)

Each spike records: question, method, result, decision, and the spec or ADR changes it caused. Spike code lives in `spikes/` and is deleted at the end of Phase 1 (ADR-13).

| Spike | Status |
| --- | --- |
| S1: Relay echo call | **Done** 2026-12-10: call reached the local WebSocket through ngrok; setup 366 ms after answer |
| S2: barge-in setting | **Done**: with `reportInputDuringAgentSpeech="none"`, interrupting speech still arrived as a `prompt`. Spec unchanged |
| S3: config mid-call | **Answered (retest 2026-12-10)**: `config` changes are applied and confirmed by Twilio, and `interruptible` works. But with `reportInputDuringAgentSpeech: dtmf`, speech **still arrived as a prompt while the agent was speaking**. Safety gap for the read-back: see I-21 |
| S4: session fork | SDK path built in S6 part 2 but not yet run (no credit); CLI path not started |
| S5: MCP tasks | Not started |
| S6: Claude through OpenRouter | Part 1 run 2026-12-10 (3/4 pass); part 2 blocked: OpenRouter account has $0 credit |

---

## S1–S3: one Conversation Relay call (2026-12-10)

**Method.** `spikes/s1-relay-echo/run.ts`: a local HTTP + WebSocket server on port 8080 behind `ngrok http 8080` (free tier, India). One outbound call from the US Twilio number to the owner's Indian mobile, TwiML `<ConversationRelay url="wss://…/relay" dtmfDetection="true" interruptible="any" reportInputDuringAgentSpeech="none">` with `<Parameter name="spike" value="s1"/>`. The server echoes prompts, and keypad 5 plays a long sentence to talk over, 9 sends `config`, 0 sends `end`. Every status callback and WebSocket message was timestamped.

### S1: does it work, and how fast?

**Result: yes.** Timeline (ms after `calls.create`):

| Event | ms |
| --- | --- |
| API returned | 1,061 |
| `initiated` | 1,394 |
| `ringing` | 3,642 |
| `in-progress` (owner picked up) | 7,596 |
| WebSocket upgrade | 7,653 (57 ms after answer) |
| `setup` message | 7,962 (366 ms after answer) |
| greeting text sent | 7,962 (same ms as `setup`) |

- **QA-8 (ring within 10 s of the gate):** the phone rang 3.6 s after the API call, leaving about 6 s for gate + compile within the budget.
- **QA-9 (first audio ≤ 1.5 s after pickup):** our first text left the server 366 ms after answer. TTS time on Twilio's side isn't visible to the server; the owner's impression of the delay is recorded below.
- `setup` carried `customParameters: {"spike":"s1"}` and `callStatus: "IN_PROGRESS"`, as documented.
- Every status callback validated with `X-Twilio-Signature` over `https://<host>/status`.
- The app-sent `end` closed the socket with code 1000, then the call completed.
- STT was accurate on an Indian mobile line ("Hello. My name is Amal Raj." transcribed exactly).

**WebSocket handshake signature (ADR-14 step 2): answered.** The upgrade request carries `X-Twilio-Signature`, and it validates with `twilio.validateRequest(authToken, signature, "wss://<host>/relay", {})`, the exact `wss://` URL with path and **no** trailing slash (the `/relay/` and `https://` forms did not validate). ADR-14's step 2 applies as written: validate the upgrade, plus the per-call token.

### S2: is barge-in delivered with `reportInputDuringAgentSpeech="none"`?

**Result: yes.** During the long sentence the owner talked over it: Twilio sent `interrupt` (`utteranceUntilInterrupt` = the part already spoken, `durationUntilInterruptMs` 13,774), then the interrupting utterance arrived as a normal `prompt` 1.7 s later. A second `interrupt` followed when the echo reply was itself talked over. **Decision:** keep the Spec's conversation-phase setting (`interruptible: any`, `reportInputDuringAgentSpeech: none`); the `speech` fallback isn't needed.

### S3: does `config` change settings mid-call?

**Result: partly.** After keypad 9 the server sent `{"type":"config","session":{"interruptible":"dtmf","reportInputDuringAgentSpeech":"dtmf"}}`. Twilio returned no `error` (so both field names and values were accepted). On the next long sentence the owner talked over it again and **no `interrupt` arrived**: the `interruptible` change took effect. A `prompt` did arrive 18.6 s after the sentence started, which is roughly when the sentence ended, so it may have been speech after playback rather than speech reported during it. Whether `reportInputDuringAgentSpeech` changed is **inconclusive**. The owner confirmed by ear that this second long sentence **played to the end without being cut off**, which confirms the `interruptible` change. Next: repeat with a sentence whose length is known, and subscribe to `events` for `configUpdated` to read back the applied settings.


### S3 retest: does `reportInputDuringAgentSpeech` suppress speech? (2026-12-10)

**Method.** `spikes/s1-relay-echo/s3.ts`. TwiML started with `interruptible="none" reportInputDuringAgentSpeech="none" events="config-updated"`, so the agent was never cut off. Each round sent a `config`, then a 20-number countdown (about 18 s of speech). The owner said a word at "three" and pressed 7 at "ten". Times are from the start of each round.

| Round | Setting sent (Twilio confirmed via `info` / `configUpdated` at +0.3 s) | Speech during countdown | Keypad 7 during countdown |
| --- | --- | --- | --- |
| 1 | `reportInputDuringAgentSpeech: speech` | "Apple." arrived as a `prompt` at **+7.5 s** (expected) | not tested: the owner said "seven" aloud instead of pressing it, and that speech arrived as a `prompt` "7." at +11.2 s, mid-countdown (consistent with `speech` reporting) |
| 2 | `reportInputDuringAgentSpeech: dtmf` | **"Mango." arrived as a `prompt` at +7.8 s, mid-countdown (NOT expected)** | `dtmf` 7 arrived at **+9.9 s** (expected) |

**Result.**

1. `config` changes are applied immediately and confirmed: with `events="config-updated"`, Twilio sends `{"type":"info","name":"configUpdated","value":{"session":{"reportInputDuringAgentSpeech":"dtmf"}}}` about 0.3 s later. Values come back as strings.
2. Switching to `dtmf` delivered a keypad press during agent speech (round 2). Whether `speech` holds keypad presses back (round 1) wasn't tested, because no key was pressed in that round.
3. **Switching to `dtmf` did not stop speech prompts during agent speech.** "Mango" was delivered while the countdown was still playing, with no `interrupt` (because `interruptible` was `none`). Whether this is how `reportInputDuringAgentSpeech` behaves with `interruptible="none"`, or only when it's changed mid-call, isn't known. A call with `dtmf` set in the TwiML from the start would tell the two apart.
4. On connect, Twilio reported the applied defaults: ElevenLabs voice `UgBBYS2sOqTuMpoF3BR0`, Deepgram `nova-3-general`, `speechTimeout` `auto`, `echoPromptFiltering` false.

**Decision.** YourCall cannot rely on Twilio to suppress speech during the read-back. The server must enforce it (the Implementation Plan's S3 fallback, "server-side filtering"): track whether the agent is still speaking, and during Read-back and Authenticating drop or reject any `prompt` that arrives before playback has finished. This matters for safety, not just tidiness: the full-playback rule (AR-7.2) is built on `interrupt` messages, and with `interruptible: dtmf` a spoken "confirm" during the read-back arrives as a plain `prompt` with **no** `interrupt`, so the current rule would not catch it. Open issue I-21; ADR needed before Phase 2.6. Twilio's `speaker-events` / `tokens-played` events may report when playback ends; check their docs before relying on them.

---

## S6: Claude through OpenRouter (ADR-16)

**Question.** Do the Messages API (streaming, tool use, prompt caching) and the Claude Agent SDK fork work through OpenRouter's Anthropic-compatible endpoint, which model id strings does it accept, and is first-token latency low enough for the voice path (QA-10, ≤ 1.2 s median turn reply)?

**Method.** `spikes/s6-openrouter/` (see its README).

- `pnpm messages`: lists OpenRouter's Claude slugs, probes which id strings `/v1/messages` accepts, measures first text-token latency over 20 streamed requests (`effort: low` if accepted), runs one streamed `speak` tool call, and checks `cache_read_input_tokens` on a repeated long system prompt. Pass bar for latency: p50 ≤ 800 ms, leaving room for TTS inside 1.2 s.
- `pnpm fork`: creates an Agent SDK session, forks it (`resume` + `forkSession: true`), checks the fork answers from the parent's history within 8 s, that Write/Edit/Bash are absent from its tool list, and that a write request can't create a file.
- Region: run from India now; repeat with `S6_REGION=us-east` from a US East machine before Phase 3 (the deployed server runs there).

**Result (2026-12-10, from India, model `anthropic/claude-haiku-5.5`, routing pinned to the Anthropic provider).**

| Check | Result |
| --- | --- |
| Model id accepted by `/v1/messages` | PASS: OpenRouter slug form `anthropic/claude-haiku-5.5` |
| Streaming first text token, 20 runs, `effort: low` accepted | Borderline FAIL vs the 800 ms bar: p50 834 ms, p90 1047 ms, max 1268 ms; full reply p50 1078 ms. Measured from India; the server will run in US East, so re-measure there before deciding |
| Streaming tool use (`speak`) | PASS: `stop_reason=tool_use`, valid segments with claim ids |
| Prompt caching | PASS: 19,203 tokens written, then 19,203 read on the repeat |
| Agent SDK fork (part 2) | NOT RUN: see blockers below |

Cost of part 1: $0.0033.

**Blockers found running part 2**

1. **Host credentials leak into a child Claude Code.** Run from a shell inside the Claude desktop app, the Agent SDK's subprocess inherited host variables (`CLAUDECODE`, `CLAUDE_CODE_SDK_HAS_HOST_AUTH_REFRESH`, host session and messaging-socket variables) and authenticated with the host's own sign-in; OpenRouter rejected it (401, "not an OpenRouter API key"). **Fix:** pass `Options.env` as a clean, minimal environment (PATH, HOME, TMPDIR, LANG, the three `ANTHROPIC_*` variables, model pins). This is also least privilege for the fork: it never sees Twilio, database or signing secrets. Applied in `fork.ts`.
2. **The OpenRouter account has no credit.** The key's $50 is only its spending cap; the account shows `total_credits: 0`, `is_free_tier: true`, balance −$0.0033. OpenRouter let the first tiny requests through, then refused the fork (402: Claude Code reserves up to 128,000 output tokens per request and the balance can't cover it). **Fix for later:** `CLAUDE_CODE_MAX_OUTPUT_TOKENS=1024` in the fork env (added; the variable name still needs checking against the Claude Code docs). No further paid calls until credit exists.
3. **Model pinning.** Claude Code may use several model slots (main, background "small fast", subagents). The fork env pins all of them (`ANTHROPIC_MODEL`, `ANTHROPIC_SMALL_FAST_MODEL`, `ANTHROPIC_DEFAULT_{HAIKU,SONNET,OPUS,FABLE}_MODEL`, `CLAUDE_CODE_SUBAGENT_MODEL`) to one cheap model so nothing more expensive can run.

**Prices on OpenRouter (Anthropic provider, per million tokens, 2026-12-10).** Haiku 5.5 $0.10 in / $0.50 out; Sonnet 5.5 $2 / $10; Opus 5.5 $4 / $20; Haiku 4.5 $1 / $5. Haiku 5.5 is 20× cheaper than Sonnet 5.5 on input.

### Findings so far (from docs and building the spike)

1. **`allowedTools` does not restrict tools (affects AR-8.4, I-12).** The Agent SDK docs say `allowedTools` lists "Tools to auto-approve without prompting … This does not restrict Claude to only these tools." Tools must be removed with `disallowedTools` (a bare name such as `"Bash"` "removes the tool from Claude's context"). The Spec's fork config (`allowedTools: ["Read","Grep","Glob"]`, `permissionMode: "dontAsk"`) is therefore not read-only by construction on its own. `dontAsk` does turn any permission prompt into a denial, but write tools would still be offered. **Fix:** add `disallowedTools: ["Write","Edit","MultiEdit","NotebookEdit","Bash"]`. The spike uses this. Spec change needed (AR-8.4 and the Spec's consultant-fork section); record it with the S4 results.
2. **Inherited env vars beat `.env` (affects ADR-16).** Node's `--env-file` and `process.loadEnvFile` don't override variables already set in the shell. A shell started from Claude Code already has `ANTHROPIC_BASE_URL` (and may have auth variables), so `.env` values could be silently ignored and a token meant for one service sent to another. The spike loads the three `ANTHROPIC_*` variables from `.env` only and overrides the shell. The real config loader needs the same rule (noted in ADR-16).
3. **OpenRouter model ids.** Its models list uses slugs like `anthropic/claude-3.5-sonnet`. Which form `/v1/messages` accepts is not documented; the spike probes both slug and Anthropic-style ids.

**Decision.** Pending credit. Part 1 shows OpenRouter works for the Messages API with Haiku 5.5 (ids, streaming, tool use, caching). Still open: the fork (part 2) and the latency measurement from US East.
