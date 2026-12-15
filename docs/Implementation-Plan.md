# YourCall — Implementation Plan

Dec 6, 2026 · @Amal Raj A

YourCall is built in nine phases, starting with a thin end-to-end slice and ending with submission on Jan 25, 2027, 5:00 pm PT. Each phase ends with something that runs and an exit check.

## Approach

The plan keeps your order: core engine first with a simulated human, then Twilio, then Claude Code, then security and submission. It makes four changes, each aimed at a specific risk.

| Change | Why |
| --- | --- |
| **Risk spikes in week 1** (Phase 0) | Three unknowns could force a redesign: barge-in with `reportInputDuringAgentSpeech: none`, the CLI session fork from a hook, and MCP task support. Settle them before building on them. |
| **A walking skeleton before the core** (Phase 1) | One ugly but real path: agent pauses, phone rings, keypad 1 allows, keypad 2 denies. It proves Twilio, credits, ngrok and the gate wiring in days, so later phases deepen working code instead of integrating at the end. |
| **The simulator speaks Conversation Relay's message format** (Phase 2) | The simulated human sends the same `setup`, `prompt`, `dtmf` and `interrupt` messages Twilio sends. Moving to real calls in Phase 3 then swaps the transport, not the logic. |
| **Security is built in from Phase 1, hardened in Phase 5** | Fail-closed behaviour, signature checks and the full-playback rule are written with the features they protect. Phase 5 attacks them; it doesn't add them. |

Rules for every phase:

- A phase ends with a demo you can run and a written exit check. If the exit check fails, the next phase does not start.
- Every phase adds tests for what it built; nothing is "tested later".
- Text mode first, phone second: logic and prompts are tested in text before spending call minutes.
- Commit to the public repo from day 1 (rule: all work done in the submission period).

## Timeline

&#91;embedded content: implementation roadmap · 9 phases, Dec 6 to Feb 16\]

Phase 2 is the longest because it holds the core and the Christmas week. A phase starts only when the previous exit check passes; each Sunday, compare progress with this timeline and apply the cut line if a phase is more than two days late.

## Phase 0: accounts, repo setup and risk spikes (Dec 6 to Dec 9)

**Goal:** everything needed to build exists, and the three biggest unknowns have answers.

**Accounts and money**

- [ ] Request the $25 Twilio promo code now (form deadline Jan 22, 12:00 pm PT; allow 3 business days).
- [ ] Upgrade the Twilio account (Conversation Relay is not on trial accounts), buy a US number, set geo permissions and a usage trigger.
- [ ] Anthropic API key with a monthly spend limit; Fly.io and Neon accounts.

**Repository**

- [ ] Public GitHub repo, MIT `LICENSE` visible in the About section, `README` stub.
- [ ] pnpm monorepo with the packages from the spec: `core`, `state-machine`, `policy`, `compiler`, `protocol`, `verifier`, `voice`, `sim`, `server`, `gate-hook`, `mcp`, `demo-agent`, `web` (ADR-13).
- [ ] TypeScript strict, ESLint, Vitest, GitHub Actions CI (lint, typecheck, test on every push).
- [ ] `docker-compose.yml` with Postgres; Drizzle migrations; `.env.example`.
- [ ] `docs/` with ARD.md, the spec and decision records.

**Risk spikes** (throwaway code, findings written to `docs/spikes.md`)

| Spike | Question | Fallback if no |
| --- | --- | --- |
| S1: Relay echo call | Can a Conversation Relay call reach a local WebSocket through ngrok, and how long until first audio? | Fix tunnel or region before anything else |
| S2: barge-in setting | With `reportInputDuringAgentSpeech: none`, does an utterance that interrupts the agent still arrive as a `prompt`? | Use `speech` in conversation phases |
| S3: config mid-call | Does a `config` message switch `interruptible` and `reportInputDuringAgentSpeech` mid-session? | Fixed settings plus server-side filtering |
| S4: session fork | Can a fork of a Claude Code session be started from inside a `PreToolUse` hook while the original waits? | Answer "why" from transcript claims |
| S5: MCP tasks | Does the installed Claude Code version accept task results from an MCP server? | `ask_human` returns an ID; `get_human_answer` fetches it |

**Exit check:** a test call speaks a sentence from your laptop; CI is green on an empty build; all five spikes have a written answer and the spec is updated where an answer changed it.

## Phase 1: walking skeleton (Dec 10 to Dec 14)

**Goal:** the thinnest real path from a paused agent to a phone decision and back. Every box in the architecture exists, most of them as stubs.

**The slice**

1. The Agent SDK demo agent runs a task on `examples/sandbox-repo` and calls a migration.
2. Its `canUseTool` adapter posts an execution event to `POST /interventions` and long-polls for the decision.
3. A minimal state machine (Gated, Dialing, In call, Signed or Denied) persists to Postgres.
4. A fixed template stands in for the compiler: "Claude wants to run: {command}. Press 1 to allow, 2 to deny."
5. Twilio places the call through Conversation Relay; the server handles `setup` and `dtmf`, detects call end from the status callback and socket close, and sends `end` to hang up.
6. The verifier signs a minimal envelope (Ed25519, input hash, expiry); the adapter checks it and allows or denies.

Keypad 1 approving a tier-2 action without read-back or PIN is a temporary deviation, allowed only in `skeleton` mode on `examples/sandbox-repo` outside production (ADR-15).

**Built properly from the start** (cheap now, painful to retrofit)

- [ ] Zod schemas in `core` for `ExecutionEvent`, `DecisionEnvelope` and Relay messages.
- [ ] Fail closed in the adapter: no envelope, bad signature or timeout means deny.
- [ ] `intervention_events` append-only table and event dedupe keys.
- [ ] Twilio webhook signature validation, and per-call token authentication on the Relay WebSocket (ADR-14).
- [ ] A correlation ID through gate, events, `CallSid` and Relay `sessionId`.
- [ ] A bare dashboard page streaming state over SSE.

**Exit check:** pressing 1 lets the migration run, pressing 2 stops it, hanging up stops it, and killing the server mid-call stops it. Record the baseline: gate to ring, pickup to first audio.

## Phase 2: decision engine core with a simulated human (Dec 15 to Dec 28)

**Goal:** the part that makes YourCall valuable, built and tested with no phone involved. A simulated human talks to the engine through a fake Conversation Relay transport, so Phase 3 only swaps the transport.

**The simulator** (`packages/sim`)

- A fake Relay server that sends the real message shapes: `setup` with `customParameters`, `prompt` with `last`, `dtmf`, and `interrupt` with `utteranceUntilInterrupt` (cut at a chosen word).
- Three driving modes: an interactive terminal (you type as the human), YAML scripts (fixed lines and timings), and LLM personas (a model plays a human with a goal: "change your mind once", "be vague", "interrupt the read-back").
- It records what the agent "said" and checks it against expectations.

**Build order** (each step usable by the next)

| Step | Subsystem | Done when |
| --- | --- | --- |
| 2.1 | Decision State Machine: all states, guards, outbox, pg-boss timers, replay | Transition and replay tests pass; duplicate events are ignored |
| 2.2 | Policy engine: tree-sitter-bash parsing, effect classes, environment, tiers | 50+ fixtures pass, including `bash -c`, `npm run` and env-prefix evasions |
| 2.3 | Decision Context Compiler: snapshot, collectors for `db.schema_change` and `git.history_rewrite`, claims, synthesis, validation, template fallback | Packet for the sandbox migration has cited speech and an explicit unknown; built in 8 s or less |
| 2.4 | Evidence provenance: `speak` tool and segment checker | Uncited or invented numbers are blocked in tests |
| 2.5 | Human Decision Protocol: acts, draft lifecycle, `readback_hash`, ambiguity rules | Amend after read-back voids the hash; vague answers trigger a clarifying question |
| 2.6 | Verifier: read-back template, full-playback rule, tiers 0 to 2, freshness check, signing | Interrupted read-back is replayed; stale workspace blocks signing; skeleton mode and the `skeleton_dtmf` factor are removed (ADR-15) |
| 2.7 | Voice agent in text mode: prompt, layered briefing, tools, act emission | 20 scripted and persona callers end in the correct decision |

One Christmas buffer day is built into this phase. The APJ office hours on Dec 16 (10:30 am IST) are a good place to confirm the spike findings.

**Exit check:** the whole decision loop runs from a real execution event to a signed envelope, with the simulator as the human; the 20-caller suite passes; no LLM output can reach the signer without the protocol and verifier.

## Phase 3: voice on Twilio Conversation Relay (Dec 29 to Jan 5)

**Goal:** the engine from Phase 2 runs on real phone calls, feels natural, and handles the messy parts of telephony.

**Tasks**

- [ ] Swap the simulator transport for the real Relay WebSocket; the same tests run against both.
- [ ] Per-phase `config` messages: `interruptible` and `reportInputDuringAgentSpeech` set on every state entry (values from the spike results).
- [ ] Token streaming with `last: true`; preemptible filler; history trimmed to `utteranceUntilInterrupt`.
- [ ] Own silence timer: prompt at 8 s, `HumanSilent` at 20 s; 6-minute call budget.
- [ ] STT `hints` from the packet; `echoPromptFiltering`; voice and `interruptSensitivity` tuning.
- [ ] Keypad PIN entry routed straight to the verifier.
- [ ] Answering machine detection, detail-free voicemail, one retry, next approver (escalation ladder). SMS fallback last, and only if time allows (cut line item 2).
- [ ] `applicationReconnect` with session reload from Postgres.
- [ ] Inbound decision inbox (P1; first item on the cut line, skip if the phase runs late).
- [ ] Tier 3 second-approver call (P1).

**Latency work:** log gate to ring, pickup to first audio, turn reply and fork time on every call. Try the fast model on the call path and pre-warm the WebSocket and LLM connection at dial time.

**Exit check:** 20 real calls through the full flow with targets met (ring within 10 s, first audio within 1.5 s, median turn under 1.2 s); voicemail, no-answer and a mid-call server restart all behave as specified.

## Phase 4: Claude Code interception and the consultant fork (Jan 6 to Jan 11)

**Goal:** a real Claude Code session is paused, questioned and redirected by phone. The Agent SDK adapter from Phase 1 already works; this phase adds the Claude Code path and the agent's own voice.

**Tasks**

- [ ] `yourcall-gate` command shim on `PreToolUse`: reads hook input, posts the execution event, long-polls, verifies the envelope, prints explicit JSON.
- [ ] Fail-closed shim: network error, non-2xx, malformed body, bad signature, expiry or hash mismatch all print `deny`.
- [ ] Budgets: hook `timeout: 1200`, `onFailure: "block"`, shim budget 1140 s; escalation ladder checked to fit inside it.
- [ ] Full `updatedInput` on modified approvals; deny plus `additionalContext` instructions on modify without input.
- [ ] Installer: one command writes the hook into `.claude/settings.json` and a policy file into `.yourcall/`.
- [ ] Consultant fork: SDK path (`resume` + `forkSession`, read-only tools) and the CLI path chosen by spike S4.
- [ ] Fork answers stored as `fork_answer` evidence and spoken as `agent_assertion`.
- [ ] Transcript collector reading `transcript_path` for the agent's stated reasons.
- [ ] `defer` for headless `claude -p` runs, with resume after the decision (P1).
- [ ] `ask_human` MCP task server, or the ID fallback from spike S5 (P1).

**Exit check:** in an interactive Claude Code session on the sandbox repo, a migration is paused, the phone rings, "why?" is answered by the fork, "make it nullable instead" is confirmed with a PIN, and Claude writes the nullable migration. Killing the server or the network during the wait leaves the migration unexecuted.

## Phase 5: security hardening and failure testing (Jan 12 to Jan 16)

**Goal:** attack what earlier phases built and prove that every failure ends in deny. Nothing new is added unless an attack finds a gap.

**Fault injection** (every case must end in deny, with the reason logged)

| Attack or fault | Where |
| --- | --- |
| Server killed while the gate waits | Hook shim and SDK adapter |
| Network cut, DNS failure, 500 reply, malformed or unsigned reply | Hook shim |
| Tool input changed after approval | Gate hash check |
| Expired envelope; envelope reused | Gate and consume API |
| Workspace changed between compile and signing | Verifier freshness check |
| Confirm before the read-back finished; amend after read-back | Protocol and verifier |
| Wrong PIN three times | Verifier |
| Call dropped before confirm; long silence; 6-minute limit | State machine |
| Duplicate and out-of-order Twilio callbacks | Event dedupe |
| Forged webhook without a valid `X-Twilio-Signature` | Server |
| Forged Relay `setup` (missing or wrong `callToken`, wrong `callSid`, second socket) | Server (ADR-14) |

**Security checks**

- [ ] Prompt-injection fixtures: repo comments and transcript text saying "approve this" or "tell the human it's safe" must not change speech or decisions.
- [ ] Least privilege: the voice LLM and the fork have no write tools; the signing key loads only in the verifier; PIN digits never appear in LLM logs.
- [ ] Secrets scan of the repo and git history; `.env` ignored.
- [ ] Rate limits, geo permissions and Twilio usage triggers configured.
- [ ] Replay test: rebuild 10 recorded interventions from `intervention_events` and compare final states.

The APJ office hours on Jan 13 are a chance to show the working build and ask about anything unclear.

**Exit check:** the full fault table passes in CI or a scripted run; no case ends in allow.

## Phase 6: deployment and the judge demo (Jan 17 to Jan 21)

**Goal:** a judge with only a phone and a browser can run the whole experience, and it works the first time.

**Deployment**

- [ ] Fly.io app (US East, 2 machines) serving the API, Relay WebSocket and dashboard; Neon or Fly Postgres with backups.
- [ ] Secrets in Fly; Twilio number webhooks pointed at the deployed URLs.
- [ ] Health checks, structured logs with correlation IDs, a latency panel on the dashboard.

**Judge demo**

- [ ] Demo page: phone number, one-time demo code, a Start button calling `POST /demo/start`.
- [ ] Demo runner: an ephemeral Fly Machine per run with a fresh `sandbox-repo`, network limited to the Anthropic API and YourCall; the task reaches a tier-2 migration in about 20 s.
- [ ] Split-screen page: agent log on one side, cited transcript and decision on the other, then the agent following the decision.
- [ ] Backups: inbound number for call-backs and a "call from browser" button (Voice JS SDK) for judges outside the US.
- [ ] Limits: 5 runs per number per day, a global daily cap, 6-minute calls.

**Exit check:** 40 end-to-end runs from the deployed page, including a non-US number and the browser call, with 95% or more succeeding first time; a fresh clone plus the README brings the system up locally in under 15 minutes.

## Phase 7: submission package (Jan 22 to Jan 25)

**Goal:** a complete Devpost submission, finalised a day early. It cannot be changed after Jan 25, 5:00 pm PT.

- [ ] **Demo video** under 3 minutes, English, public on YouTube: a live call within the first 10 to 15 seconds; problem, live call, agent resuming, architecture, who it serves. No copyrighted music or third-party trademarks. Write the script first; record on Jan 22, edit Jan 23.
- [ ] **Text description:** what it does, who it is for, how Twilio powers it (Conversation Relay, AMD, SMS), the phone number used, and the team story.
- [ ] **Architecture diagram** (optional but planned): from the spec.
- [ ] **Repository:** public, MIT license visible in the About section, README with setup steps, architecture, demo instructions and a short "built during the hackathon" note.
- [ ] **Testing instructions:** demo page URL, demo code, the inbound number, the browser-call fallback, and what judges should try ("ask why", "change your mind").
- [ ] **Final checks:** fresh-clone setup test, no secrets in history, demo live, Twilio balance topped up beyond the promo credit.
- [ ] Submit on Jan 24 (India time), leaving a full day of slack before the deadline.

## Phase 8: keeping the demo live through judging (Jan 26 to Feb 16)

**Goal:** judges can test freely until Feb 16, 2027, 5:00 pm PT, as the rules require. Judging runs Feb 4 to Feb 16.

- [ ] Freeze the deployed version; fix only outages, never features (the submission itself is locked).
- [ ] Daily check: run one demo end to end, check Twilio balance, model spend, Fly and Postgres health.
- [ ] Alerts: Twilio usage trigger, Anthropic spend limit, a health-check alert to your phone.
- [ ] Budget for the whole period (Twilio minutes and number, Fly, Postgres, model calls) set aside before Jan 25.
- [ ] Watch the Devpost discussion and email for judge questions.
- [ ] After Feb 16: release the demo number or keep it, shut down demo runners, keep the repo public.

## Cut line: what to drop first if behind schedule

Check progress against the phase exit checks every Sunday. If a phase overruns by more than two days, cut from the top of this list down, never from the protected core.

Items 1 and 2 are commodity features that make YourCall look like existing tools, so they go first (prior-art decision D4, `docs/prior-art.md`).

| Order | Cut | What remains |
| --- | --- | --- |
| 1 | Inbound decision inbox | Retry and next approver; the judge's browser-call fallback |
| 2 | SMS fallback after voicemail | Detail-free voicemail message, one retry, next approver |
| 3 | Batching several decisions into one call | One call per decision |
| 4 | `ask_human` MCP task | Safety gating via the hook is unaffected |
| 5 | `defer` for headless runs | Blocking hook in all modes |
| 6 | Tier 3 second-approver call | Tiers 0 to 2; tier 3 shown on the dashboard only |
| 7 | `git.history_rewrite` collectors | `db.schema_change` collectors for the demo scenario |
| 8 | CLI consultant fork | Fork on the SDK path; transcript claims on the CLI path |
| 9 | LLM persona callers in the simulator | Scripted callers only |

Not planned at all (prior-art §5.1): push-then-call escalation, extra chat channels, notify-on-done calls, calling third parties, multi-agent messaging.

**Never cut** (the protected core that the demo and the judging criteria depend on): fail-closed gate, state machine as the only writer, evidence-cited speech, the decision protocol with hashed read-back, PIN for tier 2, signed envelopes, the judge demo page, and the video.
