# ADR-16: Reach Claude models through OpenRouter

| | |
| --- | --- |
| **Status** | Proposed (acceptance depends on spike S6) |
| **Date** | 2026-12-10 |
| **Resolves** | I-19 |
| **Affects** | QA-8 to QA-11, AR-3.5, AR-8.4, AR-10.2, AR-10.4, CON-4; `compiler`, `voice`, `demo-agent`, deployment, `.env.example` |

## Context

The Spec and ARD call Claude through the Anthropic API in three places:

1. **Voice agent** on the live call (Messages API, streaming, tool use; fast model).
2. **Compiler synthesis** before and during dialing (Messages API; stronger model).
3. **Consultant fork** and the **hosted judge demo agent** (Claude Agent SDK).

The owner has a Claude Pro plan, which covers Claude Code on their own machine but not API access, and can't get an Anthropic API key right now. A hosted product that other people use (the judge demo) needs API billing, not a personal subscription login.

OpenRouter sells access to Claude models and documents two ways in:

- An endpoint "compatible with the Anthropic Messages API", used by Claude Code with `ANTHROPIC_BASE_URL=https://openrouter.ai/api`, `ANTHROPIC_AUTH_TOKEN=<OpenRouter key>` and `ANTHROPIC_API_KEY` set to an empty string.
- The same three variables for the Claude Agent SDK.

Its docs also say this setup is "only guaranteed to work with the Anthropic first-party provider", so routing must be pinned to Anthropic.

What OpenRouter's docs do **not** settle, and the voice path depends on: streaming behaviour, first-token latency through the extra hop, tool use with streaming, prompt caching, `stop_reason` / refusal pass-through, and which model ID strings it accepts on that endpoint.

## Decision

1. **One configuration for every Claude caller.** All Claude access reads the standard variables `ANTHROPIC_BASE_URL`, `ANTHROPIC_AUTH_TOKEN` and `ANTHROPIC_API_KEY`. For OpenRouter: base URL `https://openrouter.ai/api`, the OpenRouter key in `ANTHROPIC_AUTH_TOKEN`, and `ANTHROPIC_API_KEY` empty. Moving to the Anthropic API later is a configuration change only: unset the base URL and token, set the key. No code branches on the provider. The config loader takes these three variables from the app's own config source (`.env` locally, Fly secrets when deployed) and never lets a value inherited from the shell win, because a shell started from Claude Code may already carry `ANTHROPIC_*` variables (found while building S6).
2. **Same SDKs.** The voice agent and compiler use the official Anthropic TypeScript SDK (`@anthropic-ai/sdk`). The fork and demo agent use the Claude Agent SDK. No OpenAI-compatible shim.
3. **Model IDs are configuration.** `YOURCALL_VOICE_MODEL` and `YOURCALL_SYNTH_MODEL` hold whatever ID string spike S6 confirms the endpoint accepts. Code never hard-codes a model ID.
4. **Provider pinned to Anthropic.** The OpenRouter account (or a preset) restricts routing to the Anthropic provider, so no request silently runs on a different model host.
5. **Fail closed is unchanged.** Any LLM error, timeout or malformed response takes the paths the Spec already defines: the deterministic template packet (AR-3.5), "I couldn't reach Claude" for the fork (AR-8.6), and deny if no decision is confirmed. An LLM outage never produces an allow.
6. **Privacy.** Repo excerpts and transcripts now pass through OpenRouter as well as Anthropic. The judge demo only ever sends `examples/sandbox-repo`. Before the first real repo is used, check OpenRouter's data and logging settings and turn off any prompt logging the account allows.

7. **Cheapest model everywhere by default (added 2026-12-10).** The project has no budget for LLM usage beyond small credits, so Claude Haiku 5.5 (`anthropic/claude-haiku-5.5`, $0.10 / $0.50 per million tokens) is the default for all three roles: voice agent, compiler synthesis and consultant fork. This deviates from the Spec, which names a Sonnet-class model for synthesis. Synthesis quality is checked in Phase 2 step 2.3 against the packet validator, which already falls back to the deterministic template; a stronger model is used only if that check fails and there is budget. Every Claude Code model slot in the fork is pinned to the same model, and the fork's output is capped (`CLAUDE_CODE_MAX_OUTPUT_TOKENS`).
8. **The fork gets a clean environment (added 2026-12-10).** `Options.env` is a minimal allow-list (PATH, HOME, TMPDIR, LANG, the three `ANTHROPIC_*` variables, model pins), never the parent's full environment. Inherited host variables made a child Claude Code use the host's sign-in (S6), and the fork must not see Twilio, database or signing secrets anyway (rule 6).

## Spike S6 (must pass before acceptance)

Throwaway code in `spikes/s6-openrouter/`, findings in `docs/spikes.md`:

| Check | Pass condition |
| --- | --- |
| Messages API through the Anthropic TS SDK with `baseURL` and `authToken` | A plain request and a streamed request both succeed |
| Streaming with a user-defined tool (the `speak` shape) | `tool_use` blocks arrive and parse; `stop_reason` is correct |
| First-token latency for the voice model, 20 short requests from India and from US East | Median low enough to keep QA-10 (≤ 1.2 s turn reply) reachable. Record the numbers |
| Prompt caching | `usage.cache_read_input_tokens` is non-zero on a repeated prefix, or the gap is recorded |
| Agent SDK fork with `Read`/`Grep`/`Glob` only | A forked session answers from the parent's history; no write tools run |
| Model IDs | The exact ID strings accepted for the voice and synthesis models |

**If S6 fails on latency or streaming:** keep OpenRouter for the fork, synthesis and the demo agent, and buy Anthropic Console credits for the voice path only. That's still a configuration change (decision 1), applied per caller.

## Alternatives considered

| Option | Why not |
| --- | --- |
| Anthropic Console account with prepaid credits | Preferred if it becomes available; decision 1 keeps the switch to a config change |
| Use the owner's Pro login for everything | Covers personal Claude Code use only; not allowed for a hosted product other people use |
| OpenRouter through an OpenAI-compatible client | Loses Anthropic tool-use and streaming semantics the voice agent depends on; adds a translation layer |
| A non-Claude model for the voice path | Different tool-use behaviour, and the fork must be Claude anyway (it resumes a Claude session) |

## Consequences

- The project is unblocked without an Anthropic API key.
- One more processor sees repo content; managed by decision 6.
- An extra network hop on the latency-critical path; measured in S6.
- OpenRouter's pricing applies instead of Anthropic's list prices; budget for judging (Feb 4 to 16) must include OpenRouter credits.

## Doc changes on acceptance

- Spec "Tech stack": the live-call LLM and compiler synthesis rows say "Claude models via OpenRouter (Anthropic provider), Anthropic TS SDK"; add the env variables.
- Spec "Deployment": secrets row lists the OpenRouter key; demo runner egress "limited to OpenRouter and YourCall".
- ARD §2 system context and §9.1: "Anthropic API" → "Claude via OpenRouter (Anthropic-compatible endpoint)".
- ARD AR-10.2: demo runner egress limited to OpenRouter and YourCall.
- PRD compliance list: add OpenRouter to the third-party APIs used under their terms; Risks/Budget: OpenRouter credits.
- `.env.example`: replace `ANTHROPIC_API_KEY=replace-me` with the three variables and the two model variables.

## Tests

- `ADR-16: LLM client config reads ANTHROPIC_BASE_URL and ANTHROPIC_AUTH_TOKEN; no provider-specific branch` (unit, no network)
- `AR-3.5: synthesis failure (LLM 5xx or timeout) falls back to the template packet`
- `AR-8.6: fork error or 8 s timeout falls back to transcript claims`
- `QA-1: LLM unreachable during a call ends in deny, never allow`
