# YourCall — Product Requirements

Dec 4, 2026 · @Amal Raj A

## Overview, goals and non-goals

YourCall lets an autonomous agent phone a human for a decision, explain the situation, and get back a verified, signed decision. It must be built, submitted and demo-ready by Jan 25, 2027, 5:00 pm PT.

**Goals**

- G1. A paused agent reaches the right human by phone within 10 s of the gate firing.
- G2. The human can understand, question and decide in under 90 s for a typical intervention.
- G3. The decision returned is structured, verified and bound to the exact action approved.
- G4. Judges can trigger and experience a full intervention themselves, with nothing to install.

**Non-goals**

- The voice agent never writes code or runs commands that change state.
- No general voice assistant, chat interface or coding over the phone.
- No multi-tenant SaaS, billing or SSO for the hackathon.

## Users and personas

| Persona | Situation | Needs |
| --- | --- | --- |
| Agent owner (primary) | Developer who left Claude Code running on a task and stepped away | A short, accurate brief; the ability to ask why; a fast, safe decision |
| Second approver | Teammate or code owner pulled in for the highest-risk actions | Context without reading the history; a clear statement of what they approve |
| Agent operator | Person who sets the policies and approvers for a repo | One policy file; an audit trail of who approved what |
| Hackathon judge | Twilio evangelist or product lead testing from a web page | One-click trigger, a call that works the first time, a visible result on screen |

## User stories

- As an agent owner, I get a call when my agent tries a risky action, so I don't come back to damage or hours of stalled work.
- As an agent owner, I can interrupt the brief and ask "why?" or "what else uses this?", and get a correct answer from the agent's own context.
- As an agent owner, I can say "do it, but not on prod" and the agent proceeds with that constraint.
- As an agent owner, I can change my mind mid-call, and only my final confirmed answer counts.
- As an agent owner who misses the call, I get an SMS and can call the YourCall number back to hear what is pending.
- As an operator, I define in one policy file which actions need a human, a PIN or a second approver.
- As an operator, I can see an audit record for every intervention: who, when, what was approved, the transcript.
- As a judge, I enter my number on a demo page, watch an agent work, get called, decide, and see the agent follow my decision.

## Functional requirements

P0 must ship for the hackathon, P1 should ship, P2 is a stretch goal. Grouped by subsystem.

| ID | Requirement | Priority |
| --- | --- | --- |
| **Gate** |  |  |
| FR-1 | `yourcall-gate` command shim on `PreToolUse` that always prints an explicit decision and denies on any error | P0 |
| FR-2 | Shim budget (1140 s) inside the hook timeout (1200 s), with `onFailure: "block"` as a second layer | P0 |
| FR-3 | Agent SDK `canUseTool` adapter for the hosted judge demo agent | P0 |
| FR-4 | `defer` mode for headless `claude -p` runs, resuming the session after the decision | P1 |
| FR-5 | `ask_human` as an asynchronous MCP task for questions the agent raises itself; never used as a safety gate | P1 |
| **Policy engine** |  |  |
| FR-6 | Parse shell commands into simple commands, unwrap wrappers, resolve `npm run` scripts and migration CLIs | P0 |
| FR-7 | Classify effects and environment; highest matching tier wins; unknown commands are at least tier 1 | P0 |
| FR-8 | Policy fixture corpus run in CI | P0 |
| **Decision Context Compiler** |  |  |
| FR-9 | Snapshot the workspace and collect typed evidence per effect class, with time budgets | P0 |
| FR-10 | Derive claims (fact, agent assertion, inference, unknown), options and cited speech layers; validate the packet | P0 |
| FR-11 | Dial as soon as the headline validates; keep compiling details while the phone rings | P1 |
| **Decision State Machine** |  |  |
| FR-12 | XState machine as the only writer of intervention state, with an append-only event log and outbox | P0 |
| FR-13 | Durable timers for ring, silence, call and gate budgets; idempotent event handling | P0 |
| FR-14 | Phase-specific Conversation Relay settings sent as `config` messages on state entry | P0 |
| **Voice and protocol** |  |  |
| FR-15 | Outbound call on Conversation Relay; layered explanation; claim-cited speech only | P0 |
| FR-16 | Read-only lookups and consultant fork during the call, adding evidence to the ledger | P0 |
| FR-17 | Human Decision Protocol: utterances become typed acts validated against a draft decision | P0 |
| FR-18 | Clarifying questions for ambiguous acts; never guess | P0 |
| **Verifier** |  |  |
| FR-19 | Template read-back, `readback_hash`, and the full-playback rule for confirms | P0 |
| FR-20 | Risk tiers: confirm, caller ID, keypad PIN, second approver | P0 for tiers 0 to 2, P1 for tier 3 |
| FR-21 | Freshness check, Ed25519-signed single-use envelope bound to the exact input | P0 |
| **Calls and operations** |  |  |
| FR-22 | Voicemail detection, retry, next approver and SMS fallback inside the gate budget | P1 |
| FR-23 | Inbound decision inbox for call-backs | P1 |
| FR-24 | `applicationReconnect` with session state in Postgres | P1 |
| FR-25 | Live dashboard: state, cited transcript with sources, decision, audit log | P0 |
| FR-26 | Hosted judge demo: phone number in, sandboxed agent run, call placed | P0 |
| FR-27 | Batch several pending decisions into one call | P2 |

## Non-functional requirements

| Area | Requirement |
| --- | --- |
| Latency | Headline ready and dialing within 8 s of the gate firing. First words 1.5 s or less after pickup. Turn reply 1.2 s or less (median) for questions the packet answers. Fork answers 8 s or less, covered by filler speech. |
| Safety | Fail closed everywhere: the gate shim denies on any error, and a hook timeout never lets an action through. LLM output never authorizes an action. |
| Provenance | Every spoken fact cites a claim, and every claim cites evidence tied to a workspace snapshot. Unsupported sentences are blocked before they are spoken. |
| Integrity | Decisions are signed (Ed25519), bound to the exact input hash, the packet hash and the read-back hash, single-use, and expire after 10 minutes. A confirm counts only after the full read-back played. |
| Consistency | One writer per intervention (the state machine, under a row lock); every event is idempotent and logged, so any intervention can be replayed. |
| Reliability | Timers survive restarts; calls survive server restarts through Relay reconnect; the gate budget (1140 s) always ends in an explicit decision. |
| Privacy | No source code read aloud; no secrets in prompts; voicemail and SMS carry no action details; PINs never reach the LLM. |
| Cost | Typical intervention 2 minutes of call time or less; calls capped at 6 minutes; judge runs rate-limited per number and per day. |
| Usability | English; interruptible during conversation; explicit recovery when speech is not understood. |
| Deployability | Local: Docker Postgres and ngrok. Judging: Fly.io plus managed Postgres, always on through Feb 16, 2027. |

## Hackathon compliance requirements

Each item maps to the [official rules](https://twilio.devpost.com/rules) or the [overview page](https://twilio.devpost.com/).

- [ ] All code written during the submission period (from Dec 1, 2026); nothing derived from a pre-existing project.
- [ ] Built on Conversation Relay with a Twilio phone number. Conversation Relay is not on trial accounts: upgrade, and request the $25 promo code before Jan 22, 2027, 12:00 pm PT.
- [ ] Public GitHub repo with all source, assets and setup instructions; an open source license (MIT) visible in the repo's About section.
- [ ] Text description of features and functionality, who it serves and how Twilio powers it, including the phone number used.
- [ ] Optional architecture diagram included.
- [ ] Demo video under 3 minutes, public on YouTube, in English; a live call within the first 10 to 15 seconds; no copyrighted music or third-party trademarks without permission.
- [ ] Testing access: a demo page with an outbound call trigger plus a callable number, free and unrestricted until Feb 16, 2027, 5:00 pm PT.
- [ ] Testing instructions in English, with login details if the page is gated.
- [ ] Third-party SDKs and APIs (Twilio, Anthropic, MCP) used under their licenses and terms.
- [ ] Twilio usage funded through judging (Feb 4 to 16, 2027), since the promo code expires on Jan 25, 2027.
- [ ] Submission finalised before Jan 25, 2027, 5:00 pm PT; it cannot be changed afterwards.

## Success metrics

| Metric | Target for the demo build |
| --- | --- |
| Gate fires to phone ringing | 10 s or less |
| Pickup to first words | 1.5 s or less |
| Time to a verified decision, typical intervention | 90 s or less |
| Ambiguous answers | Caught with a clarifying question, never guessed |
| Wrong decisions executed in the test suite | 0 |
| Fail-closed on injected faults (server down, call dropped, tampered input) | 100% |
| Judge trigger works end to end | 95% or more over 40 runs |

## Milestones to Jan 25, 2027

&#91;embedded content: build roadmap · 6 phases, Dec 5 to Jan 25\]

Request the $25 promo code in phase 1 (deadline Jan 22, 12:00 pm PT). After submission, keep the demo live and funded through judging, Feb 4 to 16, 2027.

## Open questions

Decided in this revision: TypeScript, Postgres, Conversation Relay, XState, a command-hook shim rather than an HTTP hook.

- [ ] With `reportInputDuringAgentSpeech: none`, does an utterance that interrupts the agent still arrive as a prompt? Test in week 1.
- [ ] Does the Claude Code version used support MCP tasks (v2.1.304 or later), and how does the task result appear to Claude?
- [ ] Does the CLI fork flag work from inside a hook, or should the fork read the transcript instead?
- [ ] Which Claude models for the live call and for synthesis, measured by first-token latency on real calls?
- [ ] Twilio number country and geo permissions for judges outside the US.
- [ ] Budget for Twilio, Fly.io, Postgres and model usage from Jan 25 to Feb 16, 2027.
- [ ] Show a real second-approver call in the 3-minute video, or only on the dashboard?
