# YourCall — Project Concept

Dec 4, 2026 · @Amal Raj A

## Summary

YourCall is a voice line between autonomous AI agents and the humans accountable for them. When a coding agent such as Claude Code reaches a decision it should not make alone, YourCall pauses it, phones the right person, explains the situation in plain speech, answers their questions, works out what they want, confirms it, and returns a signed decision the agent must follow.

**Pitch:** your AI agent just called you, and it can explain itself.

**Entry:** Twilio Voice AI Hackathon, Track 1 (The Voice AI Agent). Submission deadline Jan 25, 2027, 5:00 pm PT.

## Problem

Coding agents now run for hours unattended, but autonomy breaks at the decisions that matter: destructive migrations, force-pushes, deleting data, spending money, choosing between two designs.

At those moments the agent has two bad options:

- **Stop and wait** for someone to notice a terminal prompt, and the work stalls for hours.
- **Guess**, and sometimes do something that cannot be undone.

Notifications (Slack, push, email) only carry an Approve or Deny button. They cannot answer "why?", "what breaks?" or "do this instead", so people either rubber-stamp them or ignore them.

## Solution: a specialised intervention agent

YourCall's voice agent is not a second coding agent. It cannot edit code or run commands that change anything. It has five jobs:

1. **Understand** the situation from a decision packet built before the phone rings.
2. **Explain** it in layers: a one-line headline first, detail only when asked.
3. **Obtain** the human's intent, including changes of mind and indirect answers.
4. **Verify** that intent with a fixed-template read-back and an identity check scaled to the risk.
5. **Return** an authorized decision, signed and bound to the exact action approved.

When the human asks something the packet cannot answer, YourCall asks the paused agent itself through a read-only **consultant fork** of its session. Answers come from the agent's own reasoning, and the real agent stays frozen and untouched.

The conversation is flexible; the control is deterministic. Four first-class subsystems carry that rule:

| Subsystem | What it does | Why it matters |
| --- | --- | --- |
| Decision Context Compiler | Turns the paused action into an evidence-backed decision packet: facts from the repo, the agent's own reasons, options, unknowns | The agent explains a real situation, not a summary of a chat log |
| Evidence provenance | Every spoken fact cites a claim, and every claim cites a file, command or transcript turn at a pinned commit | Nothing is said that can't be traced, and the human hears what is fact versus the agent's opinion |
| Decision State Machine | The single controller of each intervention: events in, commands out, every step logged | Calls, timers and failures can't leave a decision half-made; any run can be replayed |
| Human Decision Protocol | The human's speech becomes typed acts (ask, propose, amend, confirm, defer) validated against a draft decision | Changes of mind and vague answers are handled precisely, and only a confirmed, read-back decision is signed |

## Why voice is essential

Take the voice away and YourCall becomes a push notification with two buttons. Voice is what makes it work:

- **The human is away from the screen.** That is the whole point of an autonomous agent. A ringing phone reaches them; a Slack ping waits.
- **Decisions need dialogue.** "Why?", "What else uses it?" and "Do it, but skip prod" cannot be expressed as Approve or Deny.
- **It is how people already delegate.** A junior engineer phones their lead, briefs them, answers questions and gets a decision.
- **It is fast under uncertainty.** A one-minute conversation settles what an async message thread takes an hour to resolve.

## One intervention, end to end

1. **Gate.** Claude Code, cleaning up a repo, tries to run a migration that drops `users.legacy_id` on staging. A policy rule ("database changes need a human") pauses it.
2. **Compile.** Within seconds YourCall builds the decision packet: the exact action, the agent's reason, the affected code (three queries still read the column), whether it can be undone, the options and the agent's recommendation.
3. **Call.** The owner's phone rings: "Hi, it's YourCall for payments-api. Claude wants to delete a database column, but three queries still use it. Quick version or details?"
4. **Question.** "Which queries?" is answered from a read-only repo lookup. "Why does it want to drop it?" is answered by the consultant fork, in the agent's own reasoning.
5. **Decide.** "Okay, drop it... actually no, make it nullable and open an issue." YourCall follows the change of mind and builds a structured decision.
6. **Verify.** A fixed-template read-back: "Confirming: make legacy ID nullable instead of dropping it, and open an issue. Say confirm or press 1." Database actions also need a keypad PIN.
7. **Resume.** The signed decision returns to Claude Code, which writes the nullable migration and opens the issue, live on screen.

## Fit with the hackathon

YourCall is a Track 1 entry: a real-time voice agent on Conversation Relay and a Twilio number, doing real work rather than small talk.

| Rule or criterion | How YourCall meets it |
| --- | --- |
| Track 1: an agent or hotline that connects an AI orchestrator to a Twilio number | Outbound calls that gate and redirect a real coding agent; an inbound decision-inbox number |
| Required product (Conversation Relay, Agent Connect, Media Streams or SIP Trunking) | Conversation Relay for speech recognition, speech output, interruptions and turn-taking |
| Stage one pass/fail: fits the theme, uses the required APIs | Voice is the core of the product, not an add-on |
| Technological implementation | Consultant fork, typed decision contract, signed approvals, context compiled before dialing |
| Design: natural call, clear turns, graceful errors | Layered explanations, no code read aloud, recovery for voicemail, silence and ambiguity |
| Potential impact | Every team running coding agents unattended; makes autonomy safe at the risky moments |
| Innovation beyond a support bot | The caller is an AI agent, the callee is a human, and the call's outcome controls software |
| Presentation: live call end to end in under 3 minutes | Split screen: the agent pauses, the phone rings within seconds, the judge's decision changes the code |
| Testing access, free until judging ends (Feb 16, 2027) | Hosted demo page: the judge enters a number, a sandboxed agent task runs and calls them |
| New work, public repo, open source license, English | Built from Dec 2026; MIT-licensed public GitHub repo; English video and docs |

Sources: [hackathon overview](https://twilio.devpost.com/), [official rules](https://twilio.devpost.com/rules), [resources](https://twilio.devpost.com/resources).

## Differentiation

- **The direction is reversed.** In most entries a human calls a bot. In YourCall an agent calls a human, on its own initiative, at the moment it matters.
- **Voice is the control plane, not just the interface.** The call's outcome is a signed, typed decision that changes what software does next.
- **Every sentence has a source.** The agent separates facts it checked from what Claude claims, and says plainly what it could not check.
- **The agent can be cross-examined.** The consultant fork lets the human question the agent's reasoning without unfreezing it.
- **The human speaks a protocol without knowing it.** Natural speech becomes typed acts, so "actually, no" and "but not on prod" are handled exactly.
- **Deterministic control.** One state machine, a policy engine that reads what a command does, and a verifier that signs only a fully heard read-back.
- **Built for these judges.** Every developer evangelist and voice product lead has watched an agent stall on a prompt, or do something they did not expect.

## Risks and scope boundaries

| Risk | Mitigation |
| --- | --- |
| Judges cannot install Claude Code to test | Hosted demo agent (Agent SDK) on a sandbox repo, started from a web page |
| The $25 Twilio promo credit expires Jan 25, 2027, but testing must stay open until Feb 16 | Budget own funds for judging; per-number rate limits; spend alerts |
| Consultant fork answers take several seconds | Packet compiled before dialing; filler speech; most questions answered from the packet |
| A misheard answer approves the wrong thing | Fixed-template read-back, keypad confirm, decision bound to a hash of the exact action |
| The demo number is abused during judging | One-time demo code, rate limits, 3-minute call cap |

**In scope:** Claude Code (hook and MCP tool) plus one Agent SDK demo agent; English; one approver plus an optional second approver; a US Twilio number.

**Out of scope:** other agent frameworks, multi-tenant accounts, SSO, a mobile app, calls in other languages.
