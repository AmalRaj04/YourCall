# YourCall — Progress

Last updated: 2026-12-06

## Current phase

**Phase 0: accounts, repo setup and risk spikes** (planned Dec 6 to Dec 9, 2026)

Goal: everything needed to build exists, and the biggest unknowns have answers.

### Done criteria (Phase 0 exit check, from the Implementation Plan)

Phase 1 does not start until all three of these are true:

- [x] **E1.** A test call speaks a sentence from your laptop (Conversation Relay through ngrok). Passed 2026-12-10 (spike S1).
- [x] **E2.** CI is green on an empty build (lint, typecheck, test). Passed 2026-12-06 on `ae0eb8f`: [run 47632283869](https://github.com/AmalRaj04/YourCall/actions/runs/47632283869).
- [ ] **E3.** All spikes (S1 to S5, plus S6 from ADR-16) have a written answer in `docs/spikes.md`, and the spec is updated wherever an answer changed it (with an ADR in `docs/decisions/` for each change).

### Checklist

Items marked *(you)* need your accounts, money or a browser. Claude can't do them.

**0.1 Accounts and money**

- [x] *(you)* Request the $25 Twilio promo code.
- [x] *(you)* Upgrade the Twilio account, because Conversation Relay isn't available on trial accounts. SID and auth token are in the local `.env`.
- [x] *(you)* Buy a US Twilio number with Voice capability (in `.env` as `TWILIO_PHONE_NUMBER`, 2026-12-10). Not an Indian (+91) number: Twilio only allows calls to India from non-Indian numbers.
- [ ] *(you)* Set Twilio Voice geo permissions to the US and India only, adding countries later only for judges who need them.
- [ ] *(you)* Set a Twilio usage trigger (spend alert).
- [x] *(you)* Create an OpenRouter account and key with a credit limit, and restrict routing to the Anthropic provider (ADR-16).
- [ ] *(you)* Add OpenRouter credit before Phase 2.7 (I-20). The account balance is −$0.0033 with no credit bought; the dashboard's "$0.00" is the same spend rounded.
- [ ] *(you)* Create Fly.io and Neon accounts.
- [x] *(you)* Install ngrok and sign in to it (needed for E1). Config validated 2026-12-10.

**0.2 Repository**

- [x] `LICENSE` (MIT) and README added locally. *(you)* Make the GitHub repo public and set the license in its About section.
- [x] Set up the pnpm workspace on Node 22 with every package in the CLAUDE.md layout (`core`, `state-machine`, `policy`, `compiler`, `protocol`, `verifier`, `voice`, `sim`, `server`, `gate-hook`, `mcp`, `demo-agent`, `web`) and `examples/sandbox-repo`.
- [x] Configure strict TypeScript (ESM, no `any`), ESLint and Vitest, with one placeholder test per package.
- [x] Add a GitHub Actions CI workflow that runs lint, typecheck, test and `db:migrate` on every push. **→ E2: green on GitHub.**
- [x] Add `docker-compose.yml` with Postgres.
- [x] Wire up Drizzle with an empty first migration and a `pnpm db:migrate` script.
- [x] Add `.env.example` with placeholders only (including `YOURCALL_SIGNING_PRIVATE_KEY` and `YOURCALL_SIGNING_PUBLIC_KEY` from ADR-12), and make `.gitignore` cover `.env`.
- [ ] Commit `docs/` (Concept, PRD, Spec, ARD, Implementation Plan, this file) and `docs/decisions/` (template added 2026-12-06).
- [x] Accept ADR-12 to ADR-15 and apply their doc changes to the Spec, ARD, PRD, Plan and CLAUDE.md (2026-12-06).
- [x] Create `docs/spikes.md` with one section per spike: question, method, result, decision, and spec or ADR changes.

**0.3 Risk spikes** (throwaway code outside `packages/`, findings in `docs/spikes.md`)

- [x] **S1: Relay echo call.** Can a Conversation Relay call reach a local WebSocket through ngrok, and how long does first audio take? Also record whether the WebSocket upgrade carries `X-Twilio-Signature` and over which URL (ADR-14 step 2). *Fallback:* fix the tunnel or region before anything else. **→ E1** **Done 2026-12-10:** rang 3.6 s after the API call; `setup` 366 ms after answer; handshake signed over the exact `wss://` URL (see `docs/spikes.md`).
- [x] **S2: barge-in setting.** With `reportInputDuringAgentSpeech: none`, does an utterance that interrupts the agent still arrive as a `prompt`? *Fallback:* use `speech` in conversation phases. **Done:** yes, interrupting speech arrives as a `prompt`; Spec unchanged.
- [x] **S3: config mid-call.** Does a `config` message switch `interruptible` and `reportInputDuringAgentSpeech` mid-session? *Fallback:* fixed settings plus server-side filtering. **Partly answered:** `config` changed `interruptible` mid-call (no error, no further interrupts); the `reportInputDuringAgentSpeech` change is inconclusive and needs a retest. **Retest done 2026-12-10:** `config` changes are applied and confirmed (`info` / `configUpdated`), but `reportInputDuringAgentSpeech: dtmf` did **not** stop speech prompts during agent speech. Server-side filtering is required (I-21).
- [x] **S4: session fork.** Can a fork of a Claude Code session start from inside a `PreToolUse` hook (or from the server) while the original waits? *Fallback:* answer "why" from transcript claims. **CLI path done 2026-12-10:** yes; fork from inside the hook answered in 3.8 s, parent held and untouched. The fork prompt must name the held action (transcript lags). SDK path is S6 part 2.
- [x] **S5: MCP tasks.** Does the installed Claude Code version accept task results from an MCP server? *Fallback:* `ask_human` returns an ID and `get_human_answer` fetches it. **Done 2026-12-10:** yes on Claude Code 2.1.339 (2026-07-28 tasks over stdio; result arrives as a background-task notification). Needs `serveStdio` and a hand-written tasks extension; see `docs/spikes.md`.
- [ ] **S6: Claude through OpenRouter.** Do streaming, tool use, prompt caching and the Agent SDK fork work through OpenRouter's Anthropic-compatible endpoint, and what is the first-token latency from India and US East? Pass conditions are in [ADR-16](decisions/0016-claude-via-openrouter.md). *Fallback:* Anthropic Console credits for the voice path only. **Part 1 run 2026-12-10: 3/4 pass** (ids, streaming tool use, caching; latency p50 834 ms from India, re-measure from US East). **Part 2 (fork) blocked: the OpenRouter account has $0 credit** (I-20). Run `node fork.ts` with `YOURCALL_FORK_MODEL=anthropic/claude-haiku-5.5` once credit exists.
- [x] Check the hooks docs for `onFailure: "block"`, the maximum hook `timeout`, `defer` and `updatedInput`. Record the exact field names in `docs/spikes.md` (open issue I-12). **Done 2026-12-10:** all hold; `timeout: 1200` is unverified (no documented maximum). See `docs/spikes.md`.
- [ ] Update the spec and ARD wherever a spike answer changed them, with an ADR for each change. **→ E3**

## Completed steps

- 2026-12-06: Read the Concept, PRD, Spec, ARD and Implementation Plan. Listed the contradictions and gaps below. Created this file.
- 2026-12-06: Drafted ADRs in `docs/decisions/` (status Proposed, docs not yet edited): [ADR-12](decisions/0012-ed25519-envelope-signing.md) for I-1, [ADR-13](decisions/0013-naming-and-repo-layout.md) for I-2, [ADR-14](decisions/0014-relay-websocket-authentication.md) for I-11, [ADR-15](decisions/0015-phase1-skeleton-temporary-deviation.md) for I-14 and I-15. Added `0000-template.md`.
- 2026-12-06: Accepted ADR-12 to ADR-15 and applied them: Spec (naming, layout with `sim` and `spikes/`, Ed25519 signing, `key_id`, `callToken` parameter, `call_token_hash`, Relay socket auth), ARD (AR-1.4, AR-7.5, AR-10.2, ADR table), PRD (FR-1, FR-21, Integrity), Plan (Phase 0 package list, Phase 1 steps 5 and 6 plus the skeleton note, Phase 2 step 2.6, Phase 5 fault table) and CLAUDE.md (rule 5, verifier row).
- 2026-12-06: Scaffolded the monorepo. 13 packages (each exports `packageName` and has one placeholder test), strict TypeScript 6.0 with project references, ESLint 10 + typescript-eslint `strictTypeChecked`, Vitest 5, the ADR-13 name check (`scripts/check-names.mjs`), GitHub Actions CI with a Postgres 17 service, `docker-compose.yml`, `.env.example`, and Drizzle in `packages/state-machine` (it owns the schema as the sole writer) with an empty `0000_init` migration. Locally: lint, typecheck and 13/13 tests pass; `db:migrate` applies `0000_init`; lint rejects `any` and `!`.
- 2026-12-06: Pushed `main`; CI passed on GitHub (E2).
- 2026-12-10: Twilio account upgraded with the promo code. Decided on a US number (Indian numbers can't call Indian phones). Drafted [ADR-16](decisions/0016-claude-via-openrouter.md) (Proposed) for reaching Claude through OpenRouter, since no Anthropic API key is available; added spike S6.
- 2026-12-10: Built spike S6 (`spikes/s6-openrouter/`: `messages.ts`, `fork.ts`) and created `docs/spikes.md`. Two findings before running it: `allowedTools` doesn't remove tools, so the fork needs `disallowedTools` for Write/Edit/Bash (I-12, AR-8.4); and shell-inherited `ANTHROPIC_*` variables override `.env`, so the spike and the future config loader read them from `.env` only.
- 2026-12-10: Ran S6 part 1 on Haiku 5.5 through OpenRouter (cost $0.0033): model id `anthropic/claude-haiku-5.5` accepted, streaming tool use and prompt caching pass, first-token p50 834 ms from India. Part 2 found that a child Claude Code inherits the desktop host's sign-in unless given a clean `env` (fixed), then hit 402: the account has no credit. Stopped all paid calls. ADR-16 now defaults every LLM role to Haiku 5.5 and gives the fork a clean env.
- 2026-12-10: Ran spikes S1–S3 with one real Conversation Relay call (US number → owner's Indian mobile, via ngrok). E1 met. Results in `docs/spikes.md`.
- 2026-12-10: S3 retest call. Mid-call `config` works and is confirmed by Twilio, but speech still arrives as a prompt during agent speech with `reportInputDuringAgentSpeech: dtmf`. Opened I-21: the read-back's full-playback rule must not rely on Twilio suppressing speech.
- 2026-12-10: Ran spike S5 locally (no API credit): Claude Code 2.1.339 accepts MCP task results from a 2026-07-28 stdio server and resumes on the notification. Confirms ADR-5 (Claude keeps working, so MCP is never a gate). Two server gotchas recorded (`serveStdio`; capabilities in `ctx.mcpReq.envelope`).
- 2026-12-10: Ran spike S4 (CLI fork from a `PreToolUse` hook, own login): works in 3.8 s. Checked the hooks docs (I-12): `onFailure: "block"` exists (2.1.295+), `defer` and `updatedInput` match the Spec, 1200 s timeout unverified.
- 2026-12-15: Anthropic API key added (no credit yet). Renamed the OpenRouter variables in `.env` to `OPENROUTER_BASE_URL` / `OPENROUTER_API_KEY` so the Anthropic key can't be sent to OpenRouter; S6 spike and `.env.example` updated. Added `docs/prior-art.md` and its decisions (below).
- 2026-12-15: Applied prior-art D4 (Implementation Plan cut line reordered: inbound inbox, then SMS fallback, go first; not-planned list added) and D8 (CLAUDE.md: write all code new, no copying from listed projects; no commodity features). CLAUDE.md also points to `docs/prior-art.md` and `docs/spikes.md`.

## Notes for later phases

- TypeScript is pinned to `~6.0.3`, not 7.x, because typescript-eslint 8.74 supports `typescript <6.1`. Revisit when typescript-eslint supports 7.
- `tsc -b` also compiles `*.test.ts` into `dist/`; Vitest only runs tests under `src/`.
- Config files at the root and `packages/*/*.config.ts` are typechecked through `tsconfig.tools.json`.
- `web` is plain TypeScript for now; React and Vite arrive with the dashboard. `gate-hook` gets its `yourcall-gate` bin in Phase 1.
- pnpm is allowed to run `esbuild`'s install script (`onlyBuiltDependencies` in `pnpm-workspace.yaml`); every other dependency's install scripts stay blocked.

## Prior art: decisions for later phases

Source: [docs/prior-art.md](prior-art.md) (research on similar projects, as of 2026-12-13; added 2026-12-15). The general idea is not new: plugins such as CallMe already phone the developer, and many tools send Approve/Deny buttons to a phone. What's new is turning the call into a **verified authorization**. Pitch line: *Other tools ring you or hand you a button. YourCall turns the phone call into an authorization you can trust.*

| # | Decision | Phase it affects | Status |
| --- | --- | --- | --- |
| D1 | Pitch leads with trust ("the phone call becomes an authorization"), never "Claude calls you" | 7 (video, description, README) | Note for Phase 7 |
| D2 | Video opens at the dangerous moment: blocked migration → call → evidence → "why?" (fork) → amend to a third option → read-back → PIN → agent follows the **modified** decision | 7 (script) | Note for Phase 7 |
| D3 | One demo scenario, polished: the schema migration where approve and deny are both wrong and the call produces "make it nullable and open an issue" | 2 (compiler collectors, sim scripts), 6 (sandbox repo) | Note for Phases 2 and 6 |
| D4 | Commodity features minimal or cut: inbound inbox, SMS fallback, chat channels, notify-on-done, push-then-call. **Inbox and SMS move to the top of the cut line** | Implementation Plan cut line; 3 | ✅ Applied 2026-12-15: inbox and SMS are cut-line items 1 and 2; Phase 3 tasks note it |
| D5 | Effort goes to the four differentiators: evidence briefing with sources, consultant fork, decision protocol with hashed read-back, signed and verified decision. All on the never-cut list | 2–5 | Matches the Plan's never-cut list |
| D6 | Hosted judge demo stays P0 | 6 | Matches PRD FR-26 |
| D7 | Stay on Conversation Relay and explain why (per-phase input settings, DTMF verification, managed barge-in) | 7 (architecture write-up) | S2/S3 results support it; note I-21 |
| D8 | **No code reused from any project in the prior-art list**, even MIT-licensed (rules require new work; keeps originality clear) | All | ✅ Applied 2026-12-15: rule in CLAUDE.md "Working style" |
| D9 | Description gets a short "How YourCall differs" section from the comparison table (draft in prior-art.md §6) | 7 | Note for Phase 7 |

Not worth adding (scope that makes YourCall look like existing tools): push-then-call escalation, extra chat channels, calling third parties, multi-agent messaging.

**Watch list, week of Jan 19, 2027 (Phase 7):** the Twilio hackathon project gallery once published (similar entries and their framing); CallMe and claude-call releases (did either add approval or verification on a call?); the Claude Code changelog (native voice or phone approval); then update prior-art.md §3 and the description draft.

Correction made in the copy: the comparison row for signed decisions said "HMAC + input hash"; changed to "Ed25519 signature + input hash (ADR-12)".

## Open issues

Found while cross-reading the docs on 2026-12-06. Each one needs a decision (and an ADR where the spec changes) before the phase it affects.

| ID | Issue | Affects | Blocks phase |
| --- | --- | --- | --- |
| I-1 | ✅ Resolved by ADR-12. **HMAC vs the "only the verifier loads the key" rule.** The gate shim and the `canUseTool` adapter must verify an HMAC (AR-1.4, AR-1.6), but a symmetric key can't live only in `packages/verifier` (AR-10.2, CLAUDE.md rule 5). Options: Ed25519 (the verifier signs and the gates hold the public key), or the gate asks the server to verify. | verifier, gate-hook, demo-agent | 1 |
| I-2 | ✅ Resolved by ADR-13. **Package list and naming drift.** The spec's repo layout says `interlock/`, `interlock-gate` and "Interlock architecture". It leaves out `packages/sim` and puts `policy/fixtures/` at the repo root. CLAUDE.md uses `packages/policy/fixtures/`. The PRD's FR-1 and the spec's gate table show a broken `` `YourCall``-gate` ``. | spec, repo setup | 0 |
| I-3 | **Workspace access when the server is remote.** The compiler, the freshness check (AR-7.4) and the consultant fork all read the repo and the session files. The spec deploys the server to Fly, while the workspace sits on the developer's laptop (Claude Code path) or on a separate demo-runner machine (judge path). Nothing defines how evidence and the HEAD hash reach the server. | compiler, verifier, deployment | 2 (design) / 6 |
| I-4 | **No `Confirmed` state.** The spec guard and verifier check 1 say "the state machine is in Confirmed", and AR-5.7 says "Confirmed → Signed", but the state table and the ARD diagram go Read-back → Authenticating → Signed. Tier 0 "skips Authenticating", but the diagram has no edge for that. | state-machine | 2 |
| I-5 | **When is freshness checked?** The verifier says "before signing", while the state table checks freshness on *entering* Signed and the ARD says "Signed → Delivered: fresh packet". QA-6 says "packet recompiled" but the state machine ends in Superseded. Does a stale workspace re-call the human or deny? | state-machine, verifier | 2 |
| I-6 | **Tier 3's second-approver call isn't in the state machine.** The spec places the second call after the owner confirms, in a new Relay session, but Authenticating has no sub-states for dialing, an in-call phase or read-back with a second person. The "next approver" in the escalation ladder is also conflated with the "second approver" for dual control. | state-machine, calls | 3 |
| I-7 | **Caller ID on outbound calls.** Tier 1 needs "caller ID matches the approver", but on an outbound call YourCall dialed the number, so this factor only means something for inbound calls. | verifier | 2 |
| I-8 | **PINs for judges and fallback approvers.** Tier 2 needs a PIN, but only `owner` has a `pin_hash` in the policy example. The judge demo runs a tier-2 migration for a judge with no registered PIN, and nothing defines PIN provisioning (for example, show a one-time PIN on the demo page). | verifier, demo | 2 / 6 |
| I-9 | **`scope: session` vs single-use envelopes.** A session-scoped approval (allowed for tiers 0 and 1) can't also be single-use and bound to one `input_sha256`. | protocol, verifier | 2 |
| I-10 | **`lookup` can run tests.** The voice tool `lookup(kind, query)` covers "tests", but running tests can write files or touch the database, which conflicts with least privilege (rule 6). | voice | 2 |
| I-11 | ✅ Resolved by ADR-14. **The Relay WebSocket isn't authenticated.** Webhooks are signature-checked, but `WS /relay` isn't. A forged `setup` with someone else's `interventionId` could inject prompts or DTMF. | server, voice | 1 |
| I-12 | ✅ Mostly resolved 2026-12-10 (S4, S5, S6, hooks docs; see `docs/spikes.md`). Remaining: a hook `timeout` of 1200 s is unverified (docs give no maximum; test in Phase 4). | gate-hook | 4 |
| I-13 | **The S3 risk has no fallback in the ARD.** AR-5.4 is a MUST that depends on mid-call `config` working, but the risk table (R1 to R7) and the PRD's open questions don't list S3. | ARD | 0 |
| I-14 | ✅ Resolved by ADR-15. **The Phase 1 skeleton breaks tier-2 rules.** Keypad 1 allows a migration with no read-back hash and no PIN, which conflicts with AR-7.1 to AR-7.3. Per CLAUDE.md, record a temporary ADR before Phase 1. | Phase 1 | 1 |
| I-15 | ✅ Resolved by ADR-15. **Relay `end` direction.** Phase 1 says the server "handles `setup`, `dtmf` and `end`", but ARD §9.1 lists `end` as an outbound message. Call end is detected through the status callback or WebSocket close. | Phase 1 | 1 |
| I-16 | **Multi-machine routing.** On 2 Fly machines, an outbox executor may run on a different machine from the one holding the call's Relay WebSocket. Nothing defines how `speak` or `config` commands reach the right socket. | server, deployment | 6 |
| I-17 | **Schedule mismatch.** The PRD has "6 phases, Dec 5 to Jan 25" and requests the promo code in phase 1. The plan has 9 phases, Dec 6 to Feb 16, with the promo code in Phase 0. | PRD | none |
| I-18 | **Production actions if tier 3 is cut.** Cut line item 5 drops the tier-3 call, and the docs don't say whether production actions are then always denied. That's the fail-closed reading, but it should be written down. | policy, verifier | 3 |
| I-21 | **Speech during the read-back isn't suppressed by Twilio (S3).** With `reportInputDuringAgentSpeech: dtmf` set mid-call, a spoken word still arrived as a `prompt` while the agent was speaking, with no `interrupt` (since `interruptible` was not `any`). The full-playback rule (AR-7.2) only checks `interrupt` messages, so a spoken "confirm" during the read-back would get through. Fix: the server tracks agent playback and rejects prompts that arrive before the read-back finishes; ADR before Phase 2.6. Optional check: the same test with `dtmf` set in the TwiML from the start. | voice, protocol, verifier | 2.6 |
| I-20 | **No money for LLM calls or judging.** The OpenRouter account has $0 credit (`is_free_tier: true`); its free tier does not cover Anthropic models. Twilio's promo credit expires Jan 25, 2027, but the rules require free testing for judges until Feb 16, 2027, so some spending is needed whatever the LLM provider. Haiku 5.5 keeps LLM cost to roughly a cent or two per intervention (estimate). Options: buy a small OpenRouter credit; ask the hackathon organizers about sponsor credits; build Phases 1 and 2 against a mocked LLM and the deterministic template so spending starts only at Phase 2.7. | all LLM packages, Phase 6 to 8 | 2.7 |
| I-19 | (ADR-16 proposed, pending spike S6) **No Anthropic API key.** The owner has a Claude Pro plan only, which doesn't include API access, and a hosted judge demo can't run on a personal login. The voice agent, compiler synthesis, fork and demo agent all need API access. | compiler, voice, demo-agent, deployment | 0 |
