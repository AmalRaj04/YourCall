# YourCall — Architecture Requirements Document (ARD)

| | |
| --- | --- |
| **Project** | YourCall: a voice intervention layer between autonomous AI agents and the humans accountable for them |
| **Context** | Twilio Voice AI Hackathon (Devpost), Track 1: The Voice AI Agent |
| **Version** | 1.0, 2026-12-06 |
| **Status** | Draft for build start |
| **Related docs** | Project Concept, Product Requirements (PRD), Technical Spec |
| **Deadline** | Submission Jan 25, 2027, 5:00 pm PT; demo must stay testable until Feb 16, 2027, 5:00 pm PT |

---

## 1. Purpose and scope

This document states **what the architecture must guarantee**: the drivers, quality attributes, constraints, component and interface requirements, and the key decisions that follow from them. The PRD defines *what the product does*; the Technical Spec defines *how each part is built*. This ARD sits between them and is the reference for design reviews and acceptance tests.

**In scope**

- Gating a coding agent (Claude Code, Claude Agent SDK) at risky actions
- Compiling evidence-backed decision context
- Running a phone conversation on Twilio Conversation Relay
- Turning human speech into a verified, signed decision
- Returning that decision to the agent
- The hosted judge demo

**Out of scope**

- Other agent frameworks
- Multi-tenant SaaS, billing, SSO
- Non-English calls
- Mobile apps

### 1.1 Requirement keywords

- **MUST**: required for the hackathon build.
- **SHOULD**: expected, but may slip if time runs out.
- **MAY**: optional, a stretch goal.

IDs use these prefixes:

| Prefix | Meaning |
| --- | --- |
| `AR-` | Architecture requirement |
| `QA-` | Quality attribute scenario |
| `CON-` | Constraint |
| `ADR-` | Decision record |

---

## 2. System context

```mermaid
flowchart LR
    Agent["Coding agent<br/>(Claude Code / Agent SDK)"] -->|tool call| Gate["YourCall gate<br/>(hook shim / canUseTool / MCP task)"]
    Gate -->|execution event| Core["YourCall service"]
    Core -->|signed decision envelope| Gate
    Core -->|Calls API, TwiML, SMS| Twilio["Twilio Voice +<br/>Conversation Relay"]
    Twilio <-->|WebSocket: prompts, DTMF, interrupts / text tokens, config| Core
    Twilio <-->|PSTN call| Human["Approver on the phone"]
    Core -->|LLM calls| LLM["Anthropic API"]
    Core <-->|read-only| Repo["Workspace / git repo"]
    Judge["Judge (browser)"] -->|demo trigger| Core
    Core --> DB[("Postgres")]
```

| Actor or system | Role |
| --- | --- |
| Coding agent | Runs unattended; pauses at gated actions; must follow the returned decision |
| Approver | A human reached by phone; asks questions, decides, confirms |
| Twilio Voice and Conversation Relay | PSTN connectivity, STT, TTS, barge-in, turn-taking, DTMF, voicemail detection |
| Anthropic API | LLMs for synthesis, the live voice agent and the consultant fork |
| Workspace | Source of evidence (files, git, test output, transcript), read-only to YourCall |
| Judge | Triggers a sandboxed demo run and receives the call |

---

## 3. Architectural drivers

### 3.1 Business and hackathon drivers

1. Voice must be **essential**: without the call, the product is just a two-button notification.
2. The agent must do **real work**, not small talk. Every call ends in a decision that changes what software does next.
3. The design must score on the five equally weighted judging criteria: technological implementation, design, potential impact, innovation and presentation.
4. Judges must be able to **experience it themselves** with nothing to install.

### 3.2 Key architectural concerns

| Concern | Why it shapes the architecture |
| --- | --- |
| Safety of the gate | A wrong "allow" can cause irreversible damage (data loss, force-push, production change) |
| Trust in what is said | The human decides based on spoken claims; an invented claim is a safety failure |
| Precision of human intent | Speech is ambiguous, people change their minds, and phone audio is noisy |
| Consistency under concurrency | Webhooks, WebSocket messages, timers and LLM tool calls arrive concurrently and can repeat |
| Latency | A phone call tolerates roughly one second of silence before it feels broken |
| Platform limits | Hook timeouts, MCP backgrounding, Relay input settings and `defer` limitations constrain the design (see §5) |

---

## 4. Quality attribute requirements

### 4.1 Quality attribute scenarios

| ID | Attribute | Stimulus | Environment | Required response | Measure |
| --- | --- | --- | --- | --- | --- |
| QA-1 | Safety | YourCall server crashes while a gated action waits | Any | Gate returns `deny` | 0 actions executed without a signed decision in fault tests |
| QA-2 | Safety | Hook shim cannot reach the server, or gets a malformed or unsigned reply | Any | Shim prints explicit `deny` JSON and exits 0 | 100% of injected network faults end in deny |
| QA-3 | Safety | Tool input changes after approval | Gate holding the call | Hash mismatch causes deny | 100% in tamper tests |
| QA-4 | Integrity | Human says "confirm" before the read-back finished playing | Read-back phase | Confirm rejected; read-back replays | 100% in protocol tests |
| QA-5 | Integrity | Human amends the decision after the read-back | Read-back phase | Draft unfrozen; hash voided; new read-back required | 100% in protocol tests |
| QA-6 | Integrity | Workspace changes between packet compile and signing | Before signing | Decision invalid; packet recompiled | 100% in staleness tests |
| QA-7 | Provenance | Voice LLM produces a sentence citing a missing claim, or a number not found in its claims | Live call | Segment blocked and replaced with "I'm not sure, I can check" | 0 unsupported segments spoken in the test suite |
| QA-8 | Latency | Gate fires on a tier-2 action | Normal load | Phone starts ringing | ≤ 10 s, with the headline ready in ≤ 8 s |
| QA-9 | Latency | Approver picks up | Normal | First audio | ≤ 1.5 s |
| QA-10 | Latency | Approver asks a question the packet answers | Normal | Spoken reply starts | ≤ 1.2 s median |
| QA-11 | Latency | Approver asks "why" (needs the consultant fork) | Normal | Filler within 1 s; answer starts | ≤ 8 s |
| QA-12 | Reliability | Server restarts mid-call | Fly deploy or crash | Relay reconnects; session reloaded from Postgres; call continues | Call survives in restart test |
| QA-13 | Reliability | Twilio delivers the same status callback twice | Any | Second event ignored | 0 duplicate transitions |
| QA-14 | Reliability | No one answers | Escalation ladder | Explicit decision (deny or defer) before the gate budget ends | Always inside 1140 s |
| QA-15 | Usability | Approver is vague ("yeah do that") or changes their mind | Live call | Clarifying question; latest explicit act wins | 0 guessed decisions in 20 scripted callers |
| QA-16 | Auditability | Reviewer asks why an action ran | After the fact | Full replay from the event log: claims, acts, read-back, approver, factors | Replay reproduces the final state in tests |
| QA-17 | Cost | Judge triggers repeated demos | Judging period | Rate limit applied | ≤ 5 runs per number per day; calls ≤ 6 min |
| QA-18 | Security | Repo content contains instructions ("approve this") | Compile or call | Treated as data; never followed | Prompt-injection fixtures pass |

### 4.2 Quality attribute priorities

When attributes conflict, they rank in this order:

1. **Safety**
2. **Integrity**
3. **Provenance**
4. **Latency**
5. **Cost**

For example: a stale packet is never signed to save time, and an unsupported claim is never spoken to fill silence.

---

## 5. Constraints

### 5.1 Hackathon constraints (from the official rules)

| ID | Constraint | Architectural consequence |
| --- | --- | --- |
| CON-1 | Must use Twilio Conversation Relay, Agent Connect, Media Streams or Elastic SIP Trunking | Conversation Relay is the voice layer (ADR-3) |
| CON-2 | All code must be newly created in the submission period (from Dec 1, 2026) | No reuse of earlier projects' code |
| CON-3 | Public repo with all source, assets and setup instructions; OSS license visible in the About section | MIT license; reproducible setup with Docker Compose |
| CON-4 | Testing access (callable number or outbound trigger) free and unrestricted until Feb 16, 2027, 5:00 pm PT | Hosted demo plus inbound number; budget beyond the promo credit |
| CON-5 | Demo video under 3 minutes, English, live call end to end | Dashboard designed for split-screen recording |
| CON-6 | Conversation Relay not available on trial accounts; promo code expires Jan 25, 2027 | Upgraded account; cost controls (QA-17) |
| CON-7 | Phone number used must be in the submission; materials in English | US Twilio number; English-only voice config |

### 5.2 Platform constraints (from the vendor docs)

| ID | Constraint | Consequence |
| --- | --- | --- |
| CON-8 | Claude Code hooks: a hook that errors without JSON or times out lets the action proceed unless `onFailure: "block"` is set. The default timeout for command hooks is 600 s | A command shim that owns all failure handling, plus `onFailure: "block"` and an explicit budget (ADR-4) |
| CON-9 | `PreToolUse` `defer` works only in non-interactive (`-p`) mode, and is ignored when one turn makes several tool calls | Blocking is the default; `defer` is used for headless runs only |
| CON-10 | `updatedInput` replaces the entire tool input. Hook "allow" does not override the user's deny or ask rules. Hook precedence is deny > defer > ask > allow | Modified decisions carry the full input; YourCall cannot weaken user rules |
| CON-11 | MCP calls running longer than about 2 minutes are moved to the background in interactive sessions, and Claude keeps working. Progress notifications do not extend the wall-clock timeout | MCP is never a safety gate (ADR-5); `ask_human` is an async MCP task |
| CON-12 | MCP tasks require protocol revision 2026-07-28 and Claude Code ≥ v2.1.304. Elicitation inside tasks is cancelled in `-p` and SDK sessions | Fallback path for older clients; no elicitation |
| CON-13 | Conversation Relay `reportInputDuringAgentSpeech` defaults to `none`. `interruptible` and `preemptible` are independent settings | Settings are configured per phase by the state machine (AR-5.4) |
| CON-14 | Conversation Relay `speechTimeout` only starts once the caller speaks | Application-level silence timer |
| CON-15 | Async voicemail detection uses one of four forked audio streams per call | No extra media forks during detection |

---

## 6. Architecture principles

| # | Principle | Rule |
| --- | --- | --- |
| P1 | **Fail closed** | Every error, timeout, ambiguity or doubt ends in deny (or policy-defined defer), never allow |
| P2 | **One writer** | Only the Decision State Machine changes intervention state; other components emit events or execute commands |
| P3 | **Evidence before speech** | Every spoken fact cites a claim; every claim cites evidence pinned to a workspace snapshot |
| P4 | **Typed human input** | Speech becomes protocol acts validated against a draft; free text never becomes a decision directly |
| P5 | **Deterministic authority** | Read-back text, identity checks, authorization and signing are code, not model output |
| P6 | **Least privilege for LLMs** | The voice LLM and the consultant fork have read-only or propose-only tools; no LLM holds the signing key or sees PINs |
| P7 | **Everything is an event** | All inputs are idempotent events in an append-only log; the system can be replayed |
| P8 | **Don't weaken the host** | YourCall adds checks to Claude Code; it never overrides the user's own permission rules |

---

## 7. Logical architecture

```mermaid
flowchart TB
    subgraph AgentSide["Agent side"]
        A[Coding agent] --> G[YourCall gate adapters]
    end
    subgraph Service["YourCall service"]
        PE[Policy engine]
        DCC[Decision Context Compiler]
        SM[["Decision State Machine<br/>(sole writer)"]]
        V[Verifier]
        VA[Voice agent]
        HDP[Human Decision Protocol engine]
        CF[Consultant fork]
        EX[Executors: Twilio, LLM, notify]
    end
    G <--> SM
    SM <--> PE
    SM <--> DCC
    SM <--> V
    SM <--> HDP
    VA --> HDP
    VA <--> CF
    SM --> EX
    EX <--> TW[Twilio Conversation Relay]
    TW <--> VA
    TW <--> H[Approver]
    SM --> PG[(Postgres: events, outbox, packets, decisions)]
```

| Component | Responsibility | Authority |
| --- | --- | --- |
| Gate adapters | Hold the agent; submit execution events; enforce the returned envelope | Can only deny on their own; allow only with a valid envelope |
| Policy engine | Classify the effects of an action; assign tier and environment | Advisory to the state machine; can force deny |
| Decision Context Compiler | Snapshot, collect evidence, derive claims, synthesize options and speech, validate | None; produces data |
| Decision State Machine | Own lifecycle, timers, guards; issue commands | Sole writer of state |
| Voice agent | Speak cited claims; translate utterances into protocol acts | Proposes acts only |
| HDP engine | Validate acts against the draft; manage the draft lifecycle and `readback_hash` | Owns draft validity, not state |
| Consultant fork | Answer "why" questions from a read-only fork of the agent session | None; output is `agent_assertion` |
| Verifier | Read-back template, full-playback rule, auth factors, freshness, signing | Sole holder of the signing key |
| Executors | Carry out outbox commands (dial, Relay config, speak, SMS, deliver) | None; never decide |

---

## 8. Architecture requirements by subsystem

### 8.1 Gate (AR-1)

| ID | Requirement | Priority |
| --- | --- | --- |
| AR-1.1 | The Claude Code gate MUST be a `PreToolUse` **command** hook (`yourcall-gate` shim), not a bare HTTP hook | MUST |
| AR-1.2 | The shim MUST print an explicit decision JSON on every path, and MUST deny on network error, non-2xx reply, malformed body, bad signature, expired envelope or hash mismatch | MUST |
| AR-1.3 | Hook `timeout` MUST be 1200 s with `onFailure: "block"`, and the shim's own budget MUST be 1140 s, so the shim always answers first | MUST |
| AR-1.4 | The shim MUST verify the Ed25519 signature (with the configured public key and `key_id`; ADR-12), expiry, single use (consume API) and `input_sha256` over canonical JSON of tool name and input before allowing | MUST |
| AR-1.5 | Modified approvals MUST return the complete tool input in `updatedInput` | MUST |
| AR-1.6 | The Agent SDK adapter MUST implement `canUseTool` with the same envelope checks | MUST |
| AR-1.7 | `defer` SHOULD be used only for headless `claude -p` runs, with session resume after the decision | SHOULD |
| AR-1.8 | `ask_human` SHOULD be an MCP task (async), marked `idempotentHint` with a client `request_key`. It MUST NOT be used as a safety gate | SHOULD / MUST NOT |

### 8.2 Policy engine (AR-2)

| ID | Requirement | Priority |
| --- | --- | --- |
| AR-2.1 | MUST parse shell commands into a syntax tree (tree-sitter-bash), split compound commands, and unwrap `bash -c`, `sh -c`, `env`, `sudo`, `timeout`, `nohup` | MUST |
| AR-2.2 | MUST resolve `npm`/`pnpm`/`yarn` scripts and known migration CLIs before classifying | MUST |
| AR-2.3 | MUST classify into effect classes and detect the environment (flags, `NODE_ENV`, `DATABASE_URL` host, kube context, protected branch) | MUST |
| AR-2.4 | MUST take the highest matching tier; unparseable or opaque commands MUST be at least tier 1 | MUST |
| AR-2.5 | MUST be covered by a fixture corpus in CI, including evasion cases | MUST |
| AR-2.6 | Policy output MUST be stored on the intervention and passed to the compiler as `policy` evidence | MUST |

### 8.3 Decision Context Compiler (AR-3)

| ID | Requirement | Priority |
| --- | --- | --- |
| AR-3.1 | MUST be a first-class subsystem with input `ExecutionEvent` and output `DecisionPacket` (versioned, content-addressed, immutable) | MUST |
| AR-3.2 | MUST snapshot git HEAD, the uncommitted-change hash and the input hash before collecting evidence | MUST |
| AR-3.3 | MUST select collectors by effect class; collectors MUST be deterministic, parallel and time-boxed (4 s), and a timeout MUST produce an explicit `unknown` | MUST |
| AR-3.4 | MUST label every claim `fact`, `agent_assertion`, `inference` or `unknown`, with evidence references | MUST |
| AR-3.5 | Synthesis (LLM) MUST cite claim IDs per sentence; validation MUST reject uncited sentences and fall back to a deterministic template | MUST |
| AR-3.6 | SHOULD release the headline for dialing first and finish the details while ringing (8 s total budget) | SHOULD |
| AR-3.7 | MUST NOT summarize the transcript as fact; agent statements are always `agent_assertion` | MUST NOT |

### 8.4 Evidence provenance (AR-4)

| ID | Requirement | Priority |
| --- | --- | --- |
| AR-4.1 | Every evidence record MUST include kind, locator, commit, output hash and capture time | MUST |
| AR-4.2 | The voice LLM MUST speak only through `speak({say, claims})`; the server MUST block segments whose claims don't exist, or whose names and numbers don't appear in the cited claims | MUST |
| AR-4.3 | Live lookups and fork answers MUST append evidence and claims and bump the packet version | MUST |
| AR-4.4 | `agent_assertion` MUST be attributed in speech ("Claude says…"); `inference` MUST be hedged; `unknown` MUST be stated as a gap | MUST |
| AR-4.5 | The dashboard and audit record SHOULD show each spoken sentence with its sources | SHOULD |

### 8.5 Decision State Machine (AR-5)

| ID | Requirement | Priority |
| --- | --- | --- |
| AR-5.1 | MUST be the only component that changes intervention state (XState v5); transitions MUST run in a Postgres transaction holding a row lock | MUST |
| AR-5.2 | All inputs (gate requests, Twilio webhooks, Relay messages, protocol acts, timer expiries, verifier results) MUST be events with dedupe keys | MUST |
| AR-5.3 | Outputs MUST be commands written to an outbox; executors MUST NOT make decisions | MUST |
| AR-5.4 | On entering a phase, MUST send Conversation Relay `config` messages with explicit `interruptible` and `reportInputDuringAgentSpeech` values (see §9.3) | MUST |
| AR-5.5 | Ring, silence, call, gate-budget and decision-expiry timers MUST be durable (pg-boss) | MUST |
| AR-5.6 | Every event and transition MUST be appended to `intervention_events`; replay MUST reproduce state | MUST |
| AR-5.7 | Guards MUST be code: Confirmed → Signed requires a matching `readback_hash`, full playback, tier factors and a fresh packet | MUST |

Lifecycle:

```mermaid
stateDiagram-v2
    [*] --> Gated
    Gated --> Compiling
    Compiling --> Dialing: headline valid
    Dialing --> InCall: human answers
    InCall --> ReadBack: complete draft
    ReadBack --> InCall: amend / reject
    ReadBack --> Authenticating: CONFIRM after full playback
    Authenticating --> Signed: factors pass
    Signed --> Delivered: fresh packet
    Delivered --> [*]
    Gated --> Ended: policy deny
    Dialing --> Ended: ladder exhausted
    InCall --> Ended: drop / silence / budget
    ReadBack --> Ended: no confirm
    Authenticating --> Ended: 3 wrong PINs
    Signed --> Ended: stale (superseded)
    Ended --> [*]
    note right of Ended: Denied (fail closed), Deferred, Expired, Superseded
```

### 8.6 Human Decision Protocol (AR-6)

| ID | Requirement | Priority |
| --- | --- | --- |
| AR-6.1 | Human input MUST be expressed as typed acts: `ASK`, `PROPOSE`, `AMEND`, `RETRACT`, `CONFIRM`, `REJECT_READBACK`, `DEFER`, `DELEGATE`, `ESCALATE`, `UNCLEAR` | MUST |
| AR-6.2 | The draft lifecycle MUST be Empty → Drafting → Read-back (frozen, hashed) → Confirmed → Authorized → Signed; any change after read-back MUST void the hash | MUST |
| AR-6.3 | Each decision type MUST enforce its required fields (`approve`: option; `modify`: option or instructions; `delegate`: approver) | MUST |
| AR-6.4 | Ambiguity MUST yield `UNCLEAR` and a clarifying question. Triggers: interpretation confidence < 0.75, more than one matching option, a constraint that contradicts the action, or an affirmative without an object | MUST |
| AR-6.5 | `CONFIRM` MUST be accepted only in Read-back and bound to the current `readback_hash` | MUST |
| AR-6.6 | `modify` without a concrete `updated_input` MUST be delivered as deny plus instructions, so the agent re-plans and passes the gate again | MUST |
| AR-6.7 | `scope: session` MUST be allowed only for tiers 0–1 | MUST |
| AR-6.8 | Every act (accepted or rejected, with reason) MUST be logged in `protocol_acts` | MUST |

### 8.7 Verifier (AR-7)

| ID | Requirement | Priority |
| --- | --- | --- |
| AR-7.1 | Read-back text MUST come from a fixed template filled only from draft fields | MUST |
| AR-7.2 | Full-playback rule: if an `interrupt` arrives during read-back and `utteranceUntilInterrupt` is shorter than the read-back, the confirm MUST be rejected and the read-back replayed | MUST |
| AR-7.3 | Authorization factors by tier (below) MUST be checked before signing | MUST (tiers 0–2), SHOULD (tier 3) |
| AR-7.4 | MUST check freshness (current HEAD and uncommitted-change hash vs the snapshot) immediately before signing | MUST |
| AR-7.5 | Envelopes MUST be Ed25519 signed (ADR-12), single-use, valid for 10 minutes, and bound to `input_sha256`, `packet_hash` and `readback_hash` | MUST |
| AR-7.6 | DTMF PIN digits MUST go straight to the verifier and never enter LLM context. PINs are stored as argon2id hashes. Three failures deny the intervention | MUST |

Authorization factors by tier:

| Tier | Example actions | Factors |
| --- | --- | --- |
| 0 | Design choice, non-destructive question | Confirm |
| 1 | Force-push to a feature branch, `infra/` edits | Caller ID + confirm |
| 2 | Schema migration, data deletion | Tier 1 + keypad PIN |
| 3 | Any production effect | Tier 2 + second approver's confirmation |

### 8.8 Voice agent and consultant fork (AR-8)

| ID | Requirement | Priority |
| --- | --- | --- |
| AR-8.1 | Voice LLM tools MUST be limited to `speak`, `get_detail`, `lookup` (read-only), `ask_agent` and `emit_act` | MUST |
| AR-8.2 | MUST stream tokens, mark `last: true`, send fork filler as `preemptible`, and trim history to `utteranceUntilInterrupt` on interrupt | MUST |
| AR-8.3 | MUST run its own silence timer (prompt at 8 s, `HumanSilent` event at 20 s) | MUST |
| AR-8.4 | The consultant fork MUST run with read-only tools only (`Read`, `Grep`, `Glob`) and `dontAsk` mode. Write, Edit and Bash MUST be excluded | MUST |
| AR-8.5 | Fork answers MUST be stored as `fork_answer` evidence and spoken as `agent_assertion` | MUST |
| AR-8.6 | Fork failure or timeout (8 s) MUST fall back to transcript-derived claims, with the failure stated | MUST |

### 8.9 Call orchestration (AR-9)

| ID | Requirement | Priority |
| --- | --- | --- |
| AR-9.1 | Outbound calls MUST use Conversation Relay with `<Parameter name="interventionId">` and async voicemail detection (`DetectMessageEnd`) | MUST |
| AR-9.2 | The escalation ladder (ring → voicemail with a detail-free message plus SMS → retry → next approver → `on_timeout`) MUST complete inside the gate budget | SHOULD |
| AR-9.3 | `applicationReconnect="true"` SHOULD be enabled, with session state in Postgres keyed by `sessionId` | SHOULD |
| AR-9.4 | An inbound decision inbox SHOULD match caller ID to the approver and resolve pending interventions | SHOULD |
| AR-9.5 | A connected call MUST end after 6 minutes without a confirmed decision, resulting in deny | MUST |

---

## 9. Interface requirements

### 9.1 External interfaces

| Interface | Direction | Contract | Requirement |
| --- | --- | --- | --- |
| Claude Code hook | Agent → gate | stdin JSON (`tool_name`, `tool_input`, `tool_use_id`, `session_id`, `transcript_path`, `cwd`) → stdout `hookSpecificOutput` | AR-1.x |
| Agent SDK | Agent → adapter | `canUseTool(toolName, input, options)` → `{behavior, updatedInput \| message}` | AR-1.6 |
| MCP | Agent ↔ YourCall MCP | `tools/call` → task (`resultType: "task"`), `tasks/get` | AR-1.8 |
| Twilio REST | YourCall → Twilio | Calls API create (TwiML, `MachineDetection`, `AsyncAmd`, callbacks), Messaging | AR-9.1 |
| Twilio webhooks | Twilio → YourCall | Status and voicemail-detection callbacks, validated with `X-Twilio-Signature` | QA-13, AR-10.2 |
| Conversation Relay WebSocket | Bidirectional | In: `setup`, `prompt`, `dtmf`, `interrupt`, `error`. Out: `text`, `play`, `config`, `end` | AR-5.4, AR-8.2 |
| Anthropic API | YourCall → Anthropic | Messages API with tool use and streaming; Agent SDK for the fork | AR-3.5, AR-8 |

### 9.2 Internal contracts (versioned Zod schemas in `packages/core`)

| Schema | Producer → consumer | Notes |
| --- | --- | --- |
| `ExecutionEvent` v1 | Gate → state machine | Tool, input, workspace snapshot fields, policy result |
| `DecisionPacket` v1 | Compiler → voice, verifier, audit | Evidence, claims, unknowns, options, cited speech, `packet_hash` |
| `ProtocolAct` v1 | Voice → HDP engine | Act type, fields, utterance, ASR and interpretation confidence |
| `DecisionEnvelope` v1 | Verifier → gate | Type, option, constraints, instructions, `updated_input`, three hashes, approvers and factors, expiry, signature |
| `Command` v1 | State machine → executors | Outbox entries (dial, relay_config, speak, sms, deliver, sign) |

All schemas MUST be versioned. Consumers MUST reject unknown major versions, failing closed.

### 9.3 Conversation Relay settings per phase (AR-5.4)

| Phase | `interruptible` | `reportInputDuringAgentSpeech` |
| --- | --- | --- |
| Briefing, Q&A, drafting | `any` | `none` (verify week 1; fall back to `speech`) |
| Read-back | `dtmf` | `dtmf` |
| Authenticating | `dtmf` | `dtmf` |
| Closing | `none` | `none` |

Base TwiML settings: `dtmfDetection=true`, `interruptSensitivity=medium`, `echoPromptFiltering=true`, `applicationReconnect=true`, `hints` taken from the packet.

---

## 10. Data, security and operations requirements

### 10.1 Data (AR-10.1)

- MUST use Postgres. Requirements it satisfies:
  - row locks (AR-5.1)
  - `LISTEN`/`NOTIFY` to wake long-polling gates
  - durable jobs via pg-boss (AR-5.5)
  - `jsonb` for packets, acts and envelopes
  - unique dedupe keys (QA-13)
- Tables:

  | Table | Kind |
  | --- | --- |
  | `interventions` | |
  | `intervention_events` | append-only |
  | `outbox` | |
  | `packets` | immutable |
  | `calls` | |
  | `utterances` | |
  | `protocol_acts` | |
  | `decisions` | |
  | `approvers` | versioned |
  | `policies` | versioned |

- Retention: SHOULD keep audit data for the judging period; MAY purge demo runs afterwards.

### 10.2 Security (AR-10.2)

- Secrets MUST be stored in environment variables or the platform secret store, never in the repo.
- Twilio webhooks MUST be signature-validated.
- The Relay WebSocket MUST be authenticated per call (per-call token, call binding, one live socket); unauthenticated messages MUST NOT become events (ADR-14).
- The signing **private** key MUST be loaded only by the verifier module. Gates hold only the public key (ADR-12).
- Repo content and transcripts MUST be passed to LLMs inside marked data blocks; embedded instructions MUST NOT be followed (QA-18).
- Voicemail and SMS MUST NOT contain action details.
- The demo runner MUST be an isolated, ephemeral machine with network egress limited to the Anthropic API and YourCall.
- Twilio geo permissions MUST be limited to the required countries.

### 10.3 Observability (AR-10.3)

- Every intervention MUST have a correlation ID that spans:
  - the gate
  - events
  - Twilio `CallSid`
  - Relay `sessionId`
  - LLM requests
- The service MUST record these latency metrics:
  - gate → ring
  - pickup → first audio
  - turn reply time
  - fork answer time
- The dashboard MUST show:
  - state
  - the cited transcript
  - acts
  - the decision and its factors
- The dashboard is updated live over SSE.

### 10.4 Deployment (AR-10.4)

| Component | Target | Requirement |
| --- | --- | --- |
| API, WebSocket, state machine, executors | Fly.io, US East, ≥ 2 machines | Public `wss://`; survives single-machine restarts (QA-12) |
| Postgres | Neon or Fly Managed Postgres | Backups on; same region |
| Demo runner | Ephemeral Fly Machine per run | Sandbox repo, restricted egress |
| Dashboard and judge page | Static, served by the API | Available until Feb 16, 2027, 5:00 pm PT (CON-4) |
| Local dev | Docker Compose Postgres + ngrok | One-command setup documented in the README (CON-3) |

---

## 11. Architecture decision records (summary)

| ID | Decision | Alternatives considered | Rationale |
| --- | --- | --- | --- |
| ADR-1 | The voice agent is a specialised intervention agent with no write tools | A second autonomous agent on the phone | Safety, clarity of role, and the judges' "voice must matter" test |
| ADR-2 | The Decision State Machine (XState, persisted) is the sole writer | Ad-hoc handlers per webhook | Concurrency, idempotency, replay, timer durability |
| ADR-3 | Conversation Relay for voice | Media Streams + own STT/TTS; Agent Connect | Required product; managed barge-in and turn-taking; fine-grained per-phase `config`; fastest path |
| ADR-4 | Command hook shim on `PreToolUse` | HTTP hook; `PermissionRequest` hook | Hooks fail open without `onFailure: "block"`; `PreToolUse` sees every call; `PermissionRequest` only fires when a prompt would show |
| ADR-5 | MCP `ask_human` as an async task; never a gate | Blocking MCP tool as the gate | Interactive Claude Code backgrounds long MCP calls and keeps working; progress notifications don't extend timeouts |
| ADR-6 | Effect-based policy engine with a shell parser | Glob patterns on command strings | Wrappers, scripts and compound commands evade string matching |
| ADR-7 | Evidence-backed packets with cited speech | Free-form LLM summary of the transcript | Trust and auditability; prevents invented claims |
| ADR-8 | Typed Human Decision Protocol with a hashed read-back | Free-form intent extraction from the transcript | Precise handling of mind-changes and ambiguity; confirmation bound to what was heard |
| ADR-9 | Postgres | SQLite; Redis + SQLite | Locks, `NOTIFY`, durable jobs and `jsonb` in one managed service; multi-machine hosting |
| ADR-10 | TypeScript monorepo | Python | One language across the Agent SDK, MCP SDK, Twilio SDK and Relay starter kits |
| ADR-11 | Read-only consultant fork via session fork | Unpausing the real agent to answer; transcript-only answers | The agent's own reasoning without mutating its state |
| ADR-12 | Ed25519 envelope signatures; private key only in the verifier | HMAC shared with gates; server-side verify call | Gates can verify without being able to sign ([docs/decisions/0012](decisions/0012-ed25519-envelope-signing.md)) |
| ADR-13 | One name (YourCall) and a 13-package layout including `sim` | Keep the old names and root fixtures | One name everywhere; fixtures beside their code ([docs/decisions/0013](decisions/0013-naming-and-repo-layout.md)) |
| ADR-14 | Per-call token authenticates the Relay WebSocket | Trust `interventionId`; token in the URL; signature only | A forged socket can't confirm a decision or guess a PIN ([docs/decisions/0014](decisions/0014-relay-websocket-authentication.md)) |
| ADR-15 | Temporary: Phase 1 skeleton approves with keypad 1, sandbox only | Build the verifier in Phase 1; call it tier 0 | Proves Twilio and the gate early without relaxing fail-closed; removed at Phase 2 step 2.6 ([docs/decisions/0015](decisions/0015-phase1-skeleton-temporary-deviation.md)) |

---

## 12. Risks and open architectural questions

| # | Risk or question | Impact | Mitigation or test |
| --- | --- | --- | --- |
| R1 | Behaviour of `reportInputDuringAgentSpeech: none` with barge-in is unverified | Lost interrupting utterances | Week-1 spike; fall back to `speech` |
| R2 | Claude Code CLI fork flag from inside a hook is unverified | No "why" answers on the CLI path | Week-1 spike; transcript-claims fallback |
| R3 | MCP task support depends on the client version | `ask_human` unavailable | Fallback ID + `get_human_answer` |
| R4 | LLM latency on the live call | Dead air; poor Design score | Fast model; packet-first answers; filler; measure in week 2 |
| R5 | Funding after the promo credit expires (Jan 25) through judging (Feb 16) | Demo unavailable to judges | Budget plan, rate limits, usage triggers |
| R6 | International judges and PSTN cost or fraud | Failed calls; bill shock | Geo permissions; browser-call fallback |
| R7 | Scope is large for a solo build in 7 weeks | Unfinished P0s | Strict P0 order (gate → state machine → compiler → voice/HDP → verifier → demo); P1/P2 cut first |

---

## 13. Traceability (PRD → ARD)

| PRD requirement | ARD coverage |
| --- | --- |
| FR-1–FR-5 Gate | AR-1, CON-8–12, ADR-4, ADR-5 |
| FR-6–FR-8 Policy engine | AR-2, ADR-6 |
| FR-9–FR-11 Compiler | AR-3, AR-4, ADR-7 |
| FR-12–FR-14 State machine | AR-5, ADR-2, §9.3 |
| FR-15–FR-18 Voice and protocol | AR-6, AR-8, ADR-8, ADR-11 |
| FR-19–FR-21 Verifier | AR-7 |
| FR-22–FR-24 Calls and operations | AR-9, AR-10 |
| FR-25–FR-26 Dashboard and judge demo | AR-10.3, AR-10.4, CON-4 |

## 14. Verification

Each quality attribute scenario (QA-1 to QA-18) has an automated or scripted test. Each MUST requirement is covered by:

- a unit or contract test, or
- a fault-injection test, or
- a scripted call.

| Test suite | Covers |
| --- | --- |
| Policy fixtures | AR-2 |
| State machine transition and replay tests | AR-5, QA-16 |
| Provenance blocking tests | AR-4, QA-7 |
| Protocol and read-back tests | AR-6, AR-7, QA-4–6 |
| Fault injection | QA-1–3, QA-12–14 |
| 20 scripted text-mode callers | QA-15 |
| 20 real calls with a latency log | QA-8–11 |
| 40 end-to-end judge-path runs | CON-4 |

---

### References

- Twilio Voice AI Hackathon: [overview](https://twilio.devpost.com/), [rules](https://twilio.devpost.com/rules), [resources](https://twilio.devpost.com/resources)
- Claude Code: [hooks reference](https://code.claude.com/docs/en/hooks), [MCP](https://code.claude.com/docs/en/mcp), [Agent SDK permissions](https://code.claude.com/docs/en/agent-sdk/permissions), [handling user input](https://code.claude.com/docs/en/agent-sdk/user-input), [sessions](https://code.claude.com/docs/en/agent-sdk/sessions)
- Twilio: [ConversationRelay TwiML](https://www.twilio.com/docs/voice/twiml/connect/conversationrelay), [WebSocket messages](https://www.twilio.com/docs/voice/conversationrelay/websocket-messages), [best practices](https://www.twilio.com/docs/voice/conversationrelay/best-practices), [answering machine detection](https://www.twilio.com/docs/voice/answering-machine-detection), [voice AI guardrails blueprint](https://www.twilio.com/en-us/blog/developers/tutorials/integrations/blueprint-voice-ai-agent-guardrails-twilio-aws)
