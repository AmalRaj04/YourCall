# YourCall — Progress

Last updated: 2026-12-06

## Current phase

**Phase 0: accounts, repo setup and risk spikes** (planned Dec 6 to Dec 9, 2026)

Goal: everything needed to build exists, and the biggest unknowns have answers.

### Done criteria (Phase 0 exit check, from the Implementation Plan)

Phase 1 does not start until all three of these are true:

- [ ] **E1.** A test call speaks a sentence from your laptop (Conversation Relay through ngrok).
- [ ] **E2.** CI is green on an empty build (lint, typecheck, test).
- [ ] **E3.** All five spikes (S1 to S5) have a written answer in `docs/spikes.md`, and the spec is updated wherever an answer changed it (with an ADR in `docs/decisions/` for each change).

### Checklist

Items marked *(you)* need your accounts, money or a browser. Claude can't do them.

**0.1 Accounts and money**

- [ ] *(you)* Request the $25 Twilio promo code. The form deadline is Jan 22, 12:00 pm PT; allow 3 business days.
- [ ] *(you)* Upgrade the Twilio account, because Conversation Relay isn't available on trial accounts.
- [ ] *(you)* Buy a US Twilio number.
- [ ] *(you)* Set Twilio geo permissions to only the countries you need.
- [ ] *(you)* Set a Twilio usage trigger (spend alert).
- [ ] *(you)* Create an Anthropic API key with a monthly spend limit.
- [ ] *(you)* Create Fly.io and Neon accounts.
- [ ] *(you)* Install ngrok and sign in to it (needed for E1).

**0.2 Repository**

- [x] `LICENSE` (MIT) and README added locally. *(you)* Make the GitHub repo public and set the license in its About section.
- [x] Set up the pnpm workspace on Node 22 with every package in the CLAUDE.md layout (`core`, `state-machine`, `policy`, `compiler`, `protocol`, `verifier`, `voice`, `sim`, `server`, `gate-hook`, `mcp`, `demo-agent`, `web`) and `examples/sandbox-repo`.
- [x] Configure strict TypeScript (ESM, no `any`), ESLint and Vitest, with one placeholder test per package.
- [x] Add a GitHub Actions CI workflow that runs lint, typecheck, test and `db:migrate` on every push. **→ E2: passes locally; green on GitHub only after the first push.**
- [x] Add `docker-compose.yml` with Postgres.
- [x] Wire up Drizzle with an empty first migration and a `pnpm db:migrate` script.
- [x] Add `.env.example` with placeholders only (including `YOURCALL_SIGNING_PRIVATE_KEY` and `YOURCALL_SIGNING_PUBLIC_KEY` from ADR-12), and make `.gitignore` cover `.env`.
- [ ] Commit `docs/` (Concept, PRD, Spec, ARD, Implementation Plan, this file) and `docs/decisions/` (template added 2026-12-06).
- [x] Accept ADR-12 to ADR-15 and apply their doc changes to the Spec, ARD, PRD, Plan and CLAUDE.md (2026-12-06).
- [ ] Create `docs/spikes.md` with one section per spike: question, method, result, decision, and spec or ADR changes.

**0.3 Risk spikes** (throwaway code outside `packages/`, findings in `docs/spikes.md`)

- [ ] **S1: Relay echo call.** Can a Conversation Relay call reach a local WebSocket through ngrok, and how long does first audio take? Also record whether the WebSocket upgrade carries `X-Twilio-Signature` and over which URL (ADR-14 step 2). *Fallback:* fix the tunnel or region before anything else. **→ E1**
- [ ] **S2: barge-in setting.** With `reportInputDuringAgentSpeech: none`, does an utterance that interrupts the agent still arrive as a `prompt`? *Fallback:* use `speech` in conversation phases.
- [ ] **S3: config mid-call.** Does a `config` message switch `interruptible` and `reportInputDuringAgentSpeech` mid-session? *Fallback:* fixed settings plus server-side filtering.
- [ ] **S4: session fork.** Can a fork of a Claude Code session start from inside a `PreToolUse` hook (or from the server) while the original waits? *Fallback:* answer "why" from transcript claims.
- [ ] **S5: MCP tasks.** Does the installed Claude Code version accept task results from an MCP server? *Fallback:* `ask_human` returns an ID and `get_human_answer` fetches it.
- [ ] Check the hooks docs for `onFailure: "block"`, the maximum hook `timeout`, `defer` and `updatedInput`. Record the exact field names in `docs/spikes.md` (open issue I-12).
- [ ] Update the spec and ARD wherever a spike answer changed them, with an ADR for each change. **→ E3**

## Completed steps

- 2026-12-06: Read the Concept, PRD, Spec, ARD and Implementation Plan. Listed the contradictions and gaps below. Created this file.
- 2026-12-06: Drafted ADRs in `docs/decisions/` (status Proposed, docs not yet edited): [ADR-12](decisions/0012-ed25519-envelope-signing.md) for I-1, [ADR-13](decisions/0013-naming-and-repo-layout.md) for I-2, [ADR-14](decisions/0014-relay-websocket-authentication.md) for I-11, [ADR-15](decisions/0015-phase1-skeleton-temporary-deviation.md) for I-14 and I-15. Added `0000-template.md`.
- 2026-12-06: Accepted ADR-12 to ADR-15 and applied them: Spec (naming, layout with `sim` and `spikes/`, Ed25519 signing, `key_id`, `callToken` parameter, `call_token_hash`, Relay socket auth), ARD (AR-1.4, AR-7.5, AR-10.2, ADR table), PRD (FR-1, FR-21, Integrity), Plan (Phase 0 package list, Phase 1 steps 5 and 6 plus the skeleton note, Phase 2 step 2.6, Phase 5 fault table) and CLAUDE.md (rule 5, verifier row).
- 2026-12-06: Scaffolded the monorepo. 13 packages (each exports `packageName` and has one placeholder test), strict TypeScript 6.0 with project references, ESLint 10 + typescript-eslint `strictTypeChecked`, Vitest 5, the ADR-13 name check (`scripts/check-names.mjs`), GitHub Actions CI with a Postgres 17 service, `docker-compose.yml`, `.env.example`, and Drizzle in `packages/state-machine` (it owns the schema as the sole writer) with an empty `0000_init` migration. Locally: lint, typecheck and 13/13 tests pass; `db:migrate` applies `0000_init`; lint rejects `any` and `!`.

## Notes for later phases

- TypeScript is pinned to `~6.0.3`, not 7.x, because typescript-eslint 8.74 supports `typescript <6.1`. Revisit when typescript-eslint supports 7.
- `tsc -b` also compiles `*.test.ts` into `dist/`; Vitest only runs tests under `src/`.
- Config files at the root and `packages/*/*.config.ts` are typechecked through `tsconfig.tools.json`.
- `web` is plain TypeScript for now; React and Vite arrive with the dashboard. `gate-hook` gets its `yourcall-gate` bin in Phase 1.
- pnpm is allowed to run `esbuild`'s install script (`onlyBuiltDependencies` in `pnpm-workspace.yaml`); every other dependency's install scripts stay blocked.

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
| I-12 | **External API claims to verify.** These must be checked against the docs, not assumed: hook `onFailure: "block"`, the maximum hook `timeout`, the `defer` / `tool_deferred` behaviour, MCP task revision 2026-07-28 and Claude Code ≥ v2.1.304, and whether `allowedTools` + `dontAsk` actually *excludes* Write, Edit and Bash in the fork (AR-8.4). | gate-hook, mcp, fork | 0 |
| I-13 | **The S3 risk has no fallback in the ARD.** AR-5.4 is a MUST that depends on mid-call `config` working, but the risk table (R1 to R7) and the PRD's open questions don't list S3. | ARD | 0 |
| I-14 | ✅ Resolved by ADR-15. **The Phase 1 skeleton breaks tier-2 rules.** Keypad 1 allows a migration with no read-back hash and no PIN, which conflicts with AR-7.1 to AR-7.3. Per CLAUDE.md, record a temporary ADR before Phase 1. | Phase 1 | 1 |
| I-15 | ✅ Resolved by ADR-15. **Relay `end` direction.** Phase 1 says the server "handles `setup`, `dtmf` and `end`", but ARD §9.1 lists `end` as an outbound message. Call end is detected through the status callback or WebSocket close. | Phase 1 | 1 |
| I-16 | **Multi-machine routing.** On 2 Fly machines, an outbox executor may run on a different machine from the one holding the call's Relay WebSocket. Nothing defines how `speak` or `config` commands reach the right socket. | server, deployment | 6 |
| I-17 | **Schedule mismatch.** The PRD has "6 phases, Dec 5 to Jan 25" and requests the promo code in phase 1. The plan has 9 phases, Dec 6 to Feb 16, with the promo code in Phase 0. | PRD | none |
| I-18 | **Production actions if tier 3 is cut.** Cut line item 5 drops the tier-3 call, and the docs don't say whether production actions are then always denied. That's the fail-closed reading, but it should be written down. | policy, verifier | 3 |
