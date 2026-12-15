# YourCall — Prior Art and Differentiation

| | |
| --- | --- |
| **Status** | Reference doc for the build and the submission |
| **As of** | 2026-12-13 |
| **Method** | Public READMEs, plugin listings and product pages. Other projects' code was not audited, so "not documented" means no evidence found, not proven absent. |
| **Related** | `CONCEPT`, `PRD`, `SPEC`, `ARD.md`, `IMPLEMENTATION_PLAN` |

---

## 1. Summary

**The general idea is not new.** Several open-source plugins already phone the developer when Claude Code is done, stuck, or needs a decision. Many tools also send permission prompts to a phone as Approve/Deny buttons.

**What YourCall adds is not covered** by anything reviewed. YourCall turns the call into a **verified authorization**:

- a fail-closed gate on the action itself
- an evidence-backed briefing
- questioning the paused agent itself through a read-only fork of its session
- a typed decision protocol with a hashed read-back and tiered verification
- a signed decision bound to the exact action

**Positioning line:** *Other tools ring you or hand you a button. YourCall turns the phone call into an authorization you can trust.* (It's your call.)

---

## 2. Landscape

### 2.1 Phone-call plugins for coding agents

These are the closest category to YourCall.

| Project | What it does | Architecture | Decision handling |
| --- | --- | --- | --- |
| **CallMe** (`ZeframLou/call-me`, MIT, ~2.6k stars) | Claude Code calls your phone, watch or landline when done, stuck, or needing a decision; multi-turn; tool use during the call | Local MCP server (stdio) + ngrok; Telnyx or Twilio; OpenAI STT/TTS or local Kokoro TTS. Tools: `initiate_call`, `continue_call`, `speak_to_user`, `end_call` | The model decides when to call; the transcript returns to Claude. No documented gating of permission prompts |
| **better-call-claude** (npm) | Voice, SMS and WhatsApp in both directions; context carries across channels | Bun/Hono MCP server, Tailscale Funnel, Whisper STT + TTS; Telnyx, Twilio or Baileys | Free-form replies; approvals and hooks not documented |
| **claude-call** (PatterAI) | Claude calls third parties for an objective; calls you when the task finishes; inbound calls to the session; `dial-me-on-blocked` | Slash commands + Stop/Notification hooks; TypeScript MCP server; Patter SDK; Cloudflare tunnel; Twilio + OpenAI Realtime | Calls when a permission prompt stalls; **not documented whether the call can grant permission**. AI disclosure hard-coded |
| **AgentComms** (`plexusone`) | Phone + Discord/Slack/Telegram/WhatsApp; inbound daemon routes messages into tmux; agent-to-agent messaging | Go; Twilio + ElevenLabs/Deepgram; SQLite | Free-form replies; no structured approval flow documented |
| **Ringback** | Two-way voice over a free self-hosted SIP line; tiered alerts; presence-aware watchdog | Docker engine, Linphone SIP, ntfy/Pushover | Conversation and alerts; approvals not documented |
| **claude-code-voice** (PyPI) | Claude calls you to brainstorm or debug; live file reading during the call; markdown transcripts | Vapi + a local context server | Discussion, not approvals |
| **Generic voice MCP servers** (voice-call-mcp-server, MCP Telephone, CallMCP, Twilio's own MCP) | Give any agent the ability to place calls | Twilio + OpenAI Realtime, or the Twilio API | Not aimed at approving the agent's own actions. CallMCP gates *outbound* calls behind approval |

### 2.2 Phone approvals by push button

**Tools:** claude-remote-approver, tapproval, Greenlight, Grass, Happier, claude-ntfy-hook, cc-remote-approval, Claude Board.

**How they work:** a `PermissionRequest` hook sends the prompt to your phone as a push notification, and you tap Approve, Deny or Always approve. Anthropic's Remote Control and mobile surfaces offer one-tap approval natively as well.

**Limits:**
- The choice is binary.
- There is little context.
- You can't ask "why?" or answer "do this instead".

### 2.3 Push, then call

**Pushary** (commercial, from $9.99/mo):
- It pushes the question first and calls you if it's unanswered after 1–3 minutes, within set hours.
- You can answer on the call, and answers are recorded with the question.
- It follows a fixed rule; the model doesn't decide when to call.

### 2.4 Human-in-the-loop infrastructure

**HumanLayer** (YC):
- A `@require_approval` decorator blocks until a human approves over Slack, email, SMS or Discord.
- It is general infrastructure for agents.
- It doesn't offer a voice briefing or verification on a call.

---

## 3. Feature comparison

Legend: ✅ yes · ➖ partial or not documented · ❌ no

| Capability | CallMe-type call plugins | Push approvers | Pushary | HumanLayer | **YourCall** |
| --- | --- | --- | --- | --- | --- |
| Phone call to the developer | ✅ | ❌ | ✅ (after push) | ➖ (SMS) | ✅ |
| Gate enforced on the action (not chosen by the model) | ➖ (Patter's blocked-call notifies) | ✅ (permission hook) | ✅ | ✅ (decorator) | ✅ `PreToolUse` shim |
| **Fails closed** on errors and timeouts | ➖ | ➖ | ✅ (no auto-approve unless configured) | ➖ | ✅ explicit design rule (ARD P1) |
| Context from evidence (repo facts with sources) | ❌ | ❌ (tool and command only) | ➖ | ➖ | ✅ Decision Context Compiler |
| Separates facts from the agent's claims and from unknowns | ❌ | ❌ | ❌ | ❌ | ✅ claim types |
| Questioning the paused agent ("why?") | ➖ (talks to the live agent) | ❌ | ❌ | ❌ | ✅ read-only consultant fork |
| Outcomes beyond approve/deny (modify, constraints, defer, delegate) | ➖ (free text) | ❌ | ➖ | ➖ | ✅ typed protocol |
| Handles a change of mind mid-call | ➖ | n/a | ➖ | n/a | ✅ draft lifecycle |
| Read-back of exactly what is being approved | ❌ | ❌ | ❌ | ❌ | ✅ template + full-playback rule |
| Identity checks scaled to risk (caller ID, PIN, second approver) | ❌ | ❌ | ❌ | ➖ | ✅ tiers 0–3 |
| Decision signed and bound to the exact command | ❌ | ❌ | ❌ | ➖ | ✅ Ed25519 signature + input hash (ADR-12) |
| Workspace freshness check before execution | ❌ | ❌ | ❌ | ❌ | ✅ |
| Replayable audit log | ➖ (transcripts) | ❌ | ✅ (answers kept) | ✅ | ✅ event log |
| Judges can try it with no install | ❌ | ❌ | ✅ (hosted) | ✅ (hosted) | ✅ hosted demo |
| Inbound calls, SMS, WhatsApp, other chat channels | ✅ | ❌ | ✅ (push) | ✅ | ➖ (deliberately minimal) |

---

## 4. What this means for the hackathon

### 4.1 Risks

1. **Innovation score.** A judge who knows CallMe will discount anything pitched as "Claude calls you". The judging criterion asks for work beyond a standard bot.
2. **Similar entries.** A CallMe-style project is the obvious developer idea for Track 1. The project gallery was not yet published as of 2026-12-13.
3. **Commodity features.** Time spent on channels or notify-on-done makes YourCall look *more* like existing tools.

### 4.2 Opportunities

1. **Demand is proven.** Dozens of tools target agents stalled on approvals. Use this in **Potential impact**.
2. **The trust gap is open.** Every reviewed tool either chats freely or gives a binary button. None makes a phone answer safe to authorize a destructive action.
3. **Twilio-native depth.** Several competitors pipe OpenAI Realtime through generic telephony. YourCall uses Conversation Relay with per-phase `config`, answering machine detection and DTMF-gated verification, all built on the judges' own product.
4. **Testability.** Every open-source competitor needs local installs, a provider account and a tunnel. A hosted demo that calls the judge in about 10 seconds stands out.

---

## 5. Decisions taken from this review

| # | Decision | Affects |
| --- | --- | --- |
| D1 | **The pitch leads with trust, not calling:** "the phone call becomes an authorization". Never open with "Claude calls you". | Video, description, README |
| D2 | **The video opens at the dangerous moment:** blocked migration → call → evidence → "why?" (fork) → amend to a third option → read-back → PIN → the agent follows the *modified* decision. | Phase 7 video script |
| D3 | **One demo scenario, polished:** the schema migration where approve/deny are both wrong and the conversation produces "make it nullable and open an issue". | Phases 2, 6 |
| D4 | **Commodity features stay minimal or cut:** inbound inbox, SMS fallback, chat channels, notify-on-done, push-then-call escalation. Inbox and SMS move to the top of the cut line. | Implementation Plan cut line |
| D5 | **Effort goes to the four differentiators:** evidence briefing with sources, consultant fork, decision protocol with hashed read-back, signed and verified decision. These are on the never-cut list. | Phases 2–5 |
| D6 | **Hosted judge demo stays P0.** | Phase 6 |
| D7 | **Stay on Conversation Relay** and explain why in the submission (per-phase input settings, DTMF verification, managed barge-in). | Architecture write-up |
| D8 | **No code reused from any project listed here**, even MIT-licensed. The rules require work created during the submission period, and borrowed code would blur what's original. | Whole repo |
| D9 | **The description gets a short "How YourCall differs" section** built from §3. | Phase 7 |

### 5.1 Not worth adding

These add scope and make YourCall look more like existing tools:

- push-then-call escalation (Pushary)
- extra chat channels (better-call-claude, AgentComms)
- calling third parties (claude-call)
- multi-agent messaging (AgentComms)

---

## 6. Submission text draft: "How YourCall differs"

> Developers already have ways for an agent to ring them (CallMe and similar plugins) or to send an Approve/Deny button to their phone. Neither makes the answer safe enough to authorize a destructive action. YourCall gates the action itself and fails closed. It briefs you with evidence and says where each fact came from. It lets you question the paused agent, turns your words into a typed decision, reads it back, verifies you according to the risk, and returns a signed decision bound to the exact command. The agent then follows the decision you actually made, including a third option neither button offered.

---

## 7. Watch list

Check these before submission (week of Jan 19, 2027):

- [ ] Twilio hackathon project gallery, once published: similar entries, and their framing.
- [ ] CallMe and claude-call releases: did either add permission approval on a call, or verification?
- [ ] Claude Code changelog: native voice or phone approval features.
- [ ] Update §3 and the description draft if anything changed.

---

## Sources

- CallMe: https://github.com/ZeframLou/call-me
- CallMe coverage: https://alphasignal.ai/repo/callme-lets-claude-code-phone-you-when-it-gets-stuck
- better-call-claude: https://socket.dev/npm/package/better-call-claude
- claude-call (PatterAI): https://patterai.github.io/awesome-claude-call/
- AgentComms: https://github.com/plexusone/agentcall
- Ringback: https://github.com/mohitbadwal/ringback
- claude-code-voice: https://pypi.org/project/claude-code-voice/
- Voice Call MCP Server: https://github.com/lukaskai/voice-call-mcp-server
- CallMCP: https://glama.ai/mcp/servers/CallMCP/callmcp
- claude-remote-approver: https://github.com/yuuichieguchi/claude-remote-approver
- tapproval: https://www.producthunt.com/products/tapproval
- Greenlight: https://getgreenlight.github.io/guide-claude-code.html
- Grass: https://codeongrass.com/blog/approve-deny-coding-agent-action-mobile/
- Pushary vs CallMe: https://pushary.com/vs/call-me
- HumanLayer: https://www.ycombinator.com/companies/humanlayer
- Twilio hackathon gallery: https://twilio.devpost.com/project-gallery
