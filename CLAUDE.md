# YourCall

YourCall pauses an autonomous coding agent at risky actions and phones the human who owns it. Over the call it explains the situation with evidence, answers questions, turns the human's answer into a typed decision, verifies it, and returns a signed decision envelope that the agent must follow.

This is an entry for the Twilio Voice AI Hackathon (Track 1). The submission deadline is Jan 25, 2027, 5:00 pm PT.

## Source of truth

Read the relevant doc before you change a subsystem. If code and docs disagree, stop and ask.

- `docs/` holds: Project Concept, PRD, Technical Spec, ARD.md, and the Implementation Plan.
- **Technical Spec**: how each subsystem is built (schemas, settings, APIs).
- **ARD.md**: the requirements the code must satisfy (`AR-*`, `QA-*`, `CON-*`). Cite these IDs in commits and tests.
- **Implementation Plan**: the phases and their exit checks. Work only on the current phase.
- `docs/progress.md`: the current phase, completed steps and open issues. Update it at the end of every task.
- `docs/decisions/`: record any deviation from the spec here as a short ADR before you implement it.
- `docs/prior-art.md`: similar projects and what YourCall does differently. Read it before scoping a feature or writing submission text.
- `docs/spikes.md`: Phase 0 findings about Twilio, Claude Code, MCP and OpenRouter behaviour. Check it before relying on an external API.

## Architecture rules (never break these)

1. **Fail closed.** Any error, timeout, malformed input, bad signature or ambiguity results in `deny`. Never allow by default.
2. **The state machine is the only writer.** Only `packages/state-machine` changes intervention state. Other code emits events or runs outbox commands.
3. **Evidence before speech.** The voice agent speaks only through `speak({say, claims})`. Every spoken fact cites a claim, and every claim cites evidence.
4. **Typed human input.** Utterances become Human Decision Protocol acts. Free text never becomes a decision.
5. **Deterministic authority.** Read-back text, auth factors and signing are code, not LLM output. Only `packages/verifier` loads the signing private key (Ed25519; gates hold the public key, ADR-12).
6. **Least privilege for LLMs.** The voice LLM and the consultant fork never get write, edit or shell tools. PIN digits never enter LLM context or logs.
7. **Everything is an event.** Inputs are idempotent events with dedupe keys and are appended to `intervention_events`.

## Repo layout

| Path | Contents |
| --- | --- |
| `packages/core` | Zod schemas and shared types: ExecutionEvent, DecisionPacket, ProtocolAct, DecisionEnvelope, Command, Relay messages |
| `packages/state-machine` | XState v5 machine, guards, outbox, pg-boss timers |
| `packages/policy` | tree-sitter-bash parsing, effect classes, tiers, plus `fixtures/` |
| `packages/compiler` | Decision Context Compiler and evidence provenance |
| `packages/protocol` | Human Decision Protocol engine |
| `packages/verifier` | Read-back, auth tiers, Ed25519-signed envelopes |
| `packages/voice` | Conversation Relay handler, voice prompt and tools |
| `packages/sim` | Simulated human that speaks the Conversation Relay message format |
| `packages/server` | Fastify API, Twilio webhooks, SSE |
| `packages/gate-hook` | `yourcall-gate` Claude Code PreToolUse command shim |
| `packages/mcp` | `ask_human` MCP task server |
| `packages/demo-agent` | Agent SDK demo agent and `canUseTool` adapter |
| `packages/web` | Dashboard and judge demo page |
| `examples/sandbox-repo` | The repo the demo agent works on |

## Stack and conventions

- TypeScript strict with ESM. No `any` and no non-null `!` unless commented.
- Node 22 and pnpm workspaces.
- Validate every input at the boundary with a Zod schema from `core`. Version the schemas.
- Database: Postgres (Docker Compose locally), Drizzle migrations, pg-boss.
- Testing: Vitest. Every change ships with tests. Name tests after requirement IDs where they apply, e.g. `QA-4: confirm before full playback is rejected`.
- Logs are structured and carry the intervention correlation ID. Never log secrets, PINs or full source files.

## Commands

```bash
pnpm install
docker compose up -d          # Postgres
pnpm db:migrate
pnpm test                     # all packages
pnpm -F @yourcall/<pkg> test  # one package
pnpm lint && pnpm typecheck
```

## External APIs: check, don't guess

Before using any field or setting from Twilio Conversation Relay, Claude Code hooks, the Agent SDK or MCP, check the official docs that `docs/` links to. Copy exact field names. If a doc and the spec disagree, report it instead of guessing.

## Working style

- Plan first. For any task touching more than one file, propose a short plan and the tests before you write code.
- Work in small steps: one step from the Implementation Plan per task. Finish with tests passing, lint clean, `docs/progress.md` updated and a suggested commit message.
- Test in text mode first. Use `packages/sim` for conversation logic. Do not place real Twilio calls unless asked, because calls cost money.
- Never commit `.env`, keys or phone numbers. Use `.env.example` for placeholders.
- Write all code new. Never copy or adapt code from other projects, including those in `docs/prior-art.md`, even if MIT-licensed: the hackathon requires work created during the submission period (prior-art decision D8). Dependencies used as libraries are fine.
- Don't build commodity features that make YourCall look like existing tools (notify-on-done calls, chat channels, push-then-call, calling third parties). Effort goes to the four differentiators: evidence briefing, consultant fork, decision protocol with hashed read-back, signed decision (D4, D5).
- Do not install the YourCall hook into this repo's own `.claude/settings.json`. Use `examples/sandbox-repo` for gate testing.
