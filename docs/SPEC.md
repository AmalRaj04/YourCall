# YourCall — Technical Spec

Dec 4, 2026 · @Amal Raj A

## Architecture overview

YourCall is one TypeScript service between agents and Twilio, built around four first-class subsystems: the **Decision Context Compiler**, the **Decision State Machine**, the **Human Decision Protocol** and the **Verifier**. The state machine is the only component that changes an intervention's state; every other component either sends it events or carries out the commands it issues.

&#91;embedded content: YourCall architecture · 12 components\]

The voice agent can only propose protocol acts; it never changes state or signs. The verifier signs only when the state machine is in Confirmed, the read-back hash matches and the packet is still fresh.

| Design rule | What it means in practice |
| --- | --- |
| One writer | Only the state machine moves an intervention; components are executors |
| Evidence before speech | Every spoken fact cites a claim, and every claim cites evidence |
| Typed human input | Speech becomes protocol acts, validated against a draft decision |
| Deterministic authority | Read-back, identity and signing never depend on model output |
| Fail closed | Any error, timeout or doubt ends in deny, never allow |

## Decision state machine

The state machine is the authoritative controller of the whole workflow. Components never change an intervention directly: they send events, and the machine answers with commands.

&#91;embedded content: decision lifecycle · 8 states and one terminal row\]

Any amend during read-back returns to In call; tier 0 decisions skip Authenticating.

| Principle | Implementation |
| --- | --- |
| Single writer | Each transition runs in one Postgres transaction that holds a row lock on the intervention (`SELECT ... FOR UPDATE`) |
| Events in, commands out | Gate requests, Twilio webhooks, Relay WebSocket messages, protocol acts, timer expiries and verifier results are events. The machine returns commands (compile, dial, speak, reconfigure Relay, sign, deliver); executors run them and never decide |
| Append-only history | Every event and transition is written to `intervention_events`, so any intervention can be replayed for debugging and audit |
| Durable timers | Ring timeout, silence timeout, gate budget and decision expiry are scheduled jobs in Postgres (pg-boss), so they survive restarts |
| Idempotent events | Each event carries a dedupe key: Twilio `CallSid` plus status, Relay `sessionId` plus sequence, hook `tool_use_id` |
| Guards are code | Confirmed to Signed needs a matching read-back hash, full playback, the tier's factors and a fresh packet |
| The phase drives the call | Entering a state sends Relay `config` messages and sets which voice tools and protocol acts are allowed |

| State | Commands on entry | Main exits |
| --- | --- | --- |
| Gated | Classify the action with the policy engine | Compiling; Denied if a rule always denies |
| Compiling | Snapshot the workspace, collect evidence, synthesise speech | Dialing as soon as the headline validates |
| Dialing | Place the call with voicemail detection; start the ring timer | In call; retry or next approver; Denied or Deferred when the ladder runs out |
| In call | Conversation Relay config; allow ASK, PROPOSE, AMEND acts | Read-back when a complete draft exists; Denied on drop or long silence |
| Read-back | Freeze the draft, compute `readback_hash`, speak the template | Authenticating on a valid CONFIRM; In call on amend or reject |
| Authenticating | Ask for the PIN, or call the second approver | Signed when the factors pass; Denied after 3 wrong PINs |
| Signed | Check packet freshness, sign the envelope | Delivered; Superseded if the workspace changed |
| Delivered | Hand the envelope to the gate adapter; mark it consumed | Done |

Implementation: an XState v5 machine with typed events. Its snapshot is stored in `interventions.state_snapshot` after every transition, and commands go to an outbox table that executors consume.

## YourCall gate

The gate holds the agent while a decision is made, and it must never fail open. Each agent surface gets its own adapter; all of them call the same intervention API and receive the same signed decision envelope.

| Adapter | Used for | Holds the agent by | Returns |
| --- | --- | --- | --- |
| `yourcall-gate` command hook on `PreToolUse` | Claude Code, interactive or headless | Blocking the hook process until a decision or the gate budget | Explicit JSON: `permissionDecision` `allow` or `deny`, reason, full `updatedInput`, `additionalContext` |
| Same hook in `defer` mode | Headless `claude -p` runs only | Ending the turn with `tool_deferred`; YourCall resumes the session after the decision | `allow` with `updatedInput`, or `deny`, on the resumed run |
| `canUseTool` adapter | Agent SDK demo agent | A pending promise | `{behavior: "allow", updatedInput}` or `{behavior: "deny", message}` |
| `ask_human` MCP tool | Questions the agent raises itself; not a safety gate | An MCP task the agent waits on asynchronously | Task result, delivered as a notification |

**Hook timeout and failure behaviour**

- **A command shim, not a bare HTTP hook.** The docs say a hook that exits 1 with no JSON, or times out, lets the action proceed unless `onFailure: "block"` is set, and they don't spell out HTTP error handling. So the shim owns every failure: a network error, non-2xx reply, malformed body or bad signature makes it print an explicit `deny` and exit 0.
- **Two deadlines.** The hook's `timeout` is set to 1200 s (the default is 600 s), and the shim's own budget is 1140 s, so the shim always answers before Claude Code gives up. `onFailure: "block"` stays on as a second layer.
- **The call ladder fits the budget.** Ring, one retry, second approver and the decision window together stay under 15 minutes; after that the answer is deny, "no human decision".
- **`defer` is headless only.** Interactive sessions ignore it with a warning, and it is ignored when Claude makes several tool calls in one turn. In both cases the shim blocks instead. A deferred session stays on disk until the retention sweep (30 days by default).
- **Precedence.** When several hooks answer, deny beats defer, ask and allow, and Claude Code still applies its own deny and ask rules after a hook allows. YourCall can never override the user's deny rules.
- **`updatedInput` replaces the whole input object.** A modified decision sends the complete tool input, and that full object is what the verifier hashes and signs.
- **Why `PreToolUse`.** It runs before every tool call whether or not permission is needed, so YourCall sees calls even in permissive modes. `PermissionRequest` fires only when a prompt would appear, so it is not used.
- **Checks at the gate.** The shim recomputes SHA-256 over canonical JSON of the tool name and input, verifies the Ed25519 signature with the configured public key (ADR-12), the expiry and single use (consumed through the API). Any failure means deny.

**MCP `ask_human`: a question channel, not a gate**

- In an interactive session, an MCP call still running after two minutes moves to a background task. Claude gets a task ID and keeps working, and the result arrives later as a notification. A blocking MCP call therefore cannot hold the agent, so safety gating stays on the hook.
- `ask_human` is an MCP task: it answers `tools/call` with `resultType: "task"`, and Claude Code polls `tasks/get` until `completed`. This needs protocol revision 2026-07-28 and Claude Code v2.1.304 or later. Older clients get an intervention ID straight away and fetch the answer with `get_human_answer`.
- Progress notifications are not relied on. They reset the idle timeout (5 minutes for HTTP servers) but never extend the wall-clock `timeout`, and the docs don't say whether Claude Code sends the `progressToken` MCP requires before a server may send progress. Task polling replaces them.
- No elicitation: in `claude -p` and Agent SDK sessions, Claude Code cancels elicitation requests made inside tasks.
- The tool is marked `idempotentHint` and takes a client-supplied `request_key`, so a call repeated after a dropped connection returns the same intervention.
- Teams that want Claude to wait can set `CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS=0`. YourCall does not depend on it.

Sources: [hooks reference](https://code.claude.com/docs/en/hooks), [MCP in Claude Code](https://code.claude.com/docs/en/mcp), [Agent SDK user input](https://code.claude.com/docs/en/agent-sdk/user-input).

## Policy engine

Glob patterns on raw command strings are not enough: `npm run db:reset` hides a migration, `bash -c "..."` hides anything, and `cd infra && make apply` splits one risky action across two commands. The policy engine classifies what an action does, not how it is spelled.

1. **Normalise.** Parse Bash with a real shell parser (tree-sitter-bash). Split `&&`, `||`, `;`, pipes and subshells. Unwrap `bash -c`, `sh -c`, `env`, `sudo`, `timeout`, `nohup`. Record leading `VAR=value` assignments and track `cd`.
2. **Resolve indirection.** Expand `npm run`, `pnpm` and `yarn` scripts from `package.json`, first-level `make` targets, and known migration CLIs (Prisma, Knex, Alembic, Rails).
3. **Classify effects.** Each simple command maps to effect classes: `db.schema_change`, `db.data_delete`, `git.history_rewrite`, `git.push_protected`, `fs.delete_outside_workspace`, `infra.apply`, `package.publish`, `secrets.read`, `network.exec_remote` (for example `curl ... | sh`), or `unknown_exec`.
4. **Add context.** Target environment (flags such as `--env=prod`, `NODE_ENV`, the `DATABASE_URL` host, the kube context), the git branch and whether it is protected, and file paths resolved to absolute form with symlinks followed.
5. **Decide.** Every matching rule gives a tier and the highest tier wins. Commands that can't be analysed (`eval "$X"`, an uninspected script, downloaded code) are at least tier 1: unknown is never treated as safe.

```yaml
version: 2
approvers:
  owner:  { phone: "+1XXXXXXXXXX", pin_hash: "<argon2id>" }
  second: { phone: "+1XXXXXXXXXX" }
defaults:
  unknown_exec: 1
  on_timeout: deny
  gate_budget_s: 1140
rules:
  - effect: db.schema_change
    tier: 2
  - effect: db.data_delete
    tier: 2
  - effect: git.history_rewrite
    when: { branch_protected: true }
    tier: 3
  - effect: git.history_rewrite
    tier: 1
  - effect: infra.apply
    tier: 2
  - any_effect: true
    when: { environment: production }
    tier: 3
  - tool: Write
    path: "infra/**"
    tier: 1
  - tool: mcp__github__merge_pull_request
    tier: 1
```

- **Output:** `{tier, effects, matched_rules, environment, reasons}`. It is stored on the intervention, shown on the dashboard, and passed to the compiler as evidence of kind `policy`.
- **Tested with fixtures.** A corpus (`packages/policy/fixtures/*.yaml`, command to expected effects and tier) runs in CI and includes evasions: `bash -c`, quoted operators, env-prefixed commands, scripts behind `npm run`.
- **Complements Claude Code's own rules.** Its deny rules still apply after YourCall allows, so a user's existing deny list always wins.

## Decision Context Compiler

The compiler turns one execution event into an immutable, evidence-backed decision packet. It does not summarise the agent's conversation: it gathers facts about the action and builds every spoken claim from them.

**Input: an execution event**

```json
{
  "event_id": "evt_01",
  "agent": { "kind": "claude-code", "session_id": "...", "transcript_path": "..." },
  "tool": { "name": "Bash", "input": { "command": "npm run migrate -- drop-legacy-id" }, "tool_use_id": "toolu_..." },
  "workspace": { "cwd": "...", "git_head": "9c1e4a2", "dirty_tree_hash": "sha256:...", "branch": "feature/legacy-cleanup" },
  "policy": { "tier": 2, "effects": ["db.schema_change"], "matched_rules": ["r1"], "environment": "staging" }
}
```

**Pipeline** (each stage typed and time-boxed)

1. **Snapshot** (deterministic, 0.5 s): pin git HEAD, a hash of uncommitted changes and the exact input hash. All evidence is tied to this snapshot.
2. **Plan evidence:** the effect class picks collectors. `db.schema_change` means: parse the migration, list dropped or altered objects, find their usages, check for a down migration, identify the target database. `git.history_rewrite` means: list commits that would be lost and who else pushed to the branch.
3. **Collect** (deterministic, parallel, 4 s budget): collectors return typed evidence records. A collector that times out produces an explicit unknown, never silence.
4. **Derive claims:** deterministic facts from evidence; the agent's own statements from the transcript, labelled as the agent's; LLM inferences labelled as inferences.
5. **Assess** (rules, not LLM): reversibility, blast radius, environment, and a check that the tier still fits.
6. **Synthesise** (LLM, 3 s): options with their effects, the recommendation, and the spoken layers. Every sentence cites claim IDs.
7. **Validate:** schema check; every sentence cites existing claims; every claim cites evidence; contradictions flagged. If synthesis fails, a deterministic template packet is used instead.

The call is placed as soon as the headline validates; details keep compiling while the phone rings. Total budget: 8 s.

**Output: the decision packet** (versioned, content-addressed, immutable; a live lookup creates a new version)

```json
{
  "packet_version": 1,
  "packet_hash": "sha256:...",
  "snapshot": { "git_head": "9c1e4a2", "dirty_tree_hash": "sha256:...", "input_sha256": "sha256:...", "captured_at": "2026-12-20T03:14:07Z" },
  "action": { "tool": "Bash", "input": { "command": "npm run migrate -- drop-legacy-id" }, "effects": ["db.schema_change"], "environment": "staging", "tier": 2 },
  "evidence": [
    { "id": "ev1", "kind": "grep", "locator": "rg -n legacy_id src/", "at": "9c1e4a2", "output_hash": "sha256:...", "excerpt": "src/reports/export.ts:41 ..." },
    { "id": "ev2", "kind": "file", "locator": "migrations/0042_drop_legacy_id.sql", "at": "9c1e4a2", "output_hash": "sha256:..." },
    { "id": "ev3", "kind": "transcript", "locator": "turn 57", "output_hash": "sha256:..." }
  ],
  "claims": [
    { "id": "c1", "text": "Three queries still read users.legacy_id.", "type": "fact", "evidence": ["ev1"] },
    { "id": "c2", "text": "The migration has no down step, so the data cannot be restored.", "type": "fact", "evidence": ["ev2"] },
    { "id": "c3", "text": "Claude says the column became unused when the old SSO flow was removed.", "type": "agent_assertion", "evidence": ["ev3"] }
  ],
  "unknowns": ["Whether reports run against staging"],
  "options": [
    { "key": "A", "label": "Drop the column", "effect": "3 queries fail on their next run", "claims": ["c1", "c2"] },
    { "key": "B", "label": "Make it nullable and open an issue", "effect": "Nothing breaks; cleanup later", "claims": ["c1"] },
    { "key": "C", "label": "Stop and leave it", "effect": "Task stays incomplete", "claims": [] }
  ],
  "recommendation": { "option": "B", "by": "agent" },
  "speech": {
    "headline": [{ "say": "Claude wants to delete a database column on staging, but three queries still use it.", "claims": ["c1"] }],
    "brief": [],
    "details": { "usages": [], "reversibility": [], "why": [] }
  },
  "stt_hints": ["legacy ID", "payments API", "nullable", "migration"]
}
```

## Evidence provenance

Every important statement the voice agent makes has a source. The packet's claims are the only facts the agent may state; anything else is looked up live (and becomes a new claim) or said plainly as unknown.

| Claim type | Comes from | How it is spoken |
| --- | --- | --- |
| `fact` | Deterministic collectors: files, grep, git, test runs, policy | Stated directly: "Three queries still read it." |
| `agent_assertion` | The transcript or a consultant fork answer | Always attributed: "Claude says the column is unused." |
| `inference` | LLM reasoning over facts | Hedged: "It looks like the reports would break." |
| `unknown` | A collector that failed or timed out | Said as a gap: "I couldn't check whether reports run on staging." |

- **Evidence records** carry a kind (`file`, `grep`, `command`, `git`, `test_run`, `transcript`, `policy`, `fork_answer`), a locator, the commit it was read at, a hash of the output, and the capture time.
- **Cited speech.** The voice LLM speaks only through a `speak` tool that takes segments of `{say, claims}`. The server checks that the cited claims exist and that names and numbers in the sentence appear in them. A segment that fails is dropped and replaced with "I'm not sure about that; I can check."
- **Live lookups extend the ledger.** `lookup` and `ask_agent` add evidence and claims during the call and bump the packet version; the old version stays for the audit trail.
- **Read-back cites too.** Each option's effect in the read-back carries its claim IDs, so the record shows what the human was told before confirming.
- **Staleness check.** Before signing, the verifier compares the workspace's current HEAD and uncommitted-change hash with the packet snapshot. If they differ, the decision is invalid and the packet is recompiled.
- **Visible sources.** The dashboard shows each spoken sentence with its sources, and the audit record keeps the full ledger.

## Voice intervention agent

The voice agent runs behind a Conversation Relay WebSocket. It turns packet claims into speech and the human's speech into protocol acts; it has no authority of its own. The state machine tells it, phase by phase, which tools and acts are allowed.

**Tools** (read-only or proposing only): `speak(segments)` for claim-cited speech, `get_detail(topic)`, `lookup(kind, query)` for files, grep, diff and tests, `ask_agent(question)` for the consultant fork, and `emit_act(act)` for Human Decision Protocol acts. It cannot edit files, run commands, approve, read secrets or see PIN digits.

**Base TwiML attributes**

| Attribute | Value | Why |
| --- | --- | --- |
| `welcomeGreeting` | "Hi, this is YourCall calling about payments-api." | Audio starts the moment the call connects |
| `dtmfDetection` | `true` | Keypad confirm (1 or 2) and PIN entry |
| `interruptSensitivity` | `medium` | Fewer false cut-offs from background noise (default `high`) |
| `echoPromptFiltering` | `true` | Stops the agent responding to its own voice; works best with ElevenLabs |
| `applicationReconnect` | `true` | Survives server restarts and network drops mid-call |
| `hints` | the packet's `stt_hints` | Repo vocabulary is recognised |
| `<Parameter name="interventionId">` | the intervention ID | Arrives in the `setup` message's `customParameters` |
| `<Parameter name="callToken">` | 32 random bytes per call; only the SHA-256 is stored | Authenticates the Relay WebSocket on `setup` and on reconnect (ADR-14); never logged |

**Phase-specific settings**, sent as `config` messages when the state machine enters a phase. `reportInputDuringAgentSpeech` decides whether prompts and keypad presses reach the app while the agent is speaking, and it defaults to `none`, so it is set explicitly in every phase.

| Phase | `interruptible` | `reportInputDuringAgentSpeech` | Why |
| --- | --- | --- | --- |
| Briefing, Q&A, drafting | `any` | `none` | Barge-in stops the agent; the interrupting words arrive as the next prompt |
| Read-back | `dtmf` | `dtmf` | A cough or "yeah" cannot cut off the statement being confirmed, but keypad presses still arrive |
| Authenticating | `dtmf` | `dtmf` | PIN digits arrive even while the prompt is still playing |
| Closing | `none` | `none` | The final confirmation plays in full |

In week 1, test whether an utterance that interrupts the agent is delivered when this setting is `none`; if not, switch the conversation phases to `speech`.

**Speech handling**

- Stream tokens as `text` messages as they arrive, and mark the final token `last: true`.
- While the fork works, send filler ("Let me ask Claude") as `preemptible`, so the real answer replaces it.
- On an `interrupt` message, trim the assistant turn in history to `utteranceUntilInterrupt`, so the model knows what the human actually heard.
- Run an own silence timer, because `speechTimeout` only starts once the caller speaks: after 8 s of silence ask "Are you still there?"; after 20 s send a `HumanSilent` event to the state machine.
- On a reconnect `setup` (`connectionType: "reconnect"`), reload the session from Postgres by `sessionId` and replay buffered events.

Sources: [Conversation Relay TwiML](https://www.twilio.com/docs/voice/twiml/connect/conversationrelay), [WebSocket messages](https://www.twilio.com/docs/voice/conversationrelay/websocket-messages), [best practices](https://www.twilio.com/docs/voice/conversationrelay/best-practices).

## Consultant fork

The fork answers "why did the agent do this?" from the agent's own memory, without unpausing or changing it. A fork is a new session that starts with a copy of the original's history; the original stays unchanged ([sessions guide](https://code.claude.com/docs/en/agent-sdk/sessions)).

- **SDK path (judge demo):** `query({ resume: sessionId, forkSession: true, allowedTools: ["Read", "Grep", "Glob"], permissionMode: "dontAsk", maxTurns: 3 })`.
- **Claude Code path:** the hook input carries `session_id`; YourCall starts a headless fork of that session with the same read-only limits. Verify the CLI fork flag in week 1; if it is unavailable, answer from the transcript at `transcript_path` instead.
- **Read-only by construction.** Forks branch the conversation, not the filesystem, so a fork's file edits would be real. Write, Edit and Bash are excluded entirely, not just discouraged.
- **Answers are assertions, not facts.** Each answer is stored as `fork_answer` evidence and spoken as an `agent_assertion` claim ("Claude says..."). If it contradicts a deterministic fact, the agent says so.
- **Prompt:** "A human reviewing your pending action asks the question below. Answer in at most three spoken sentences. Do not take any action."
- **Warm fork:** created when the call is placed, reused for follow-up questions, closed when the call ends.
- **Latency:** an 8 s budget, covered by preemptible filler speech.
- **Fallback:** on an error or timeout, answer from the transcript claims and say the agent could not be reached.

## Human Decision Protocol

The human's side of the call is a typed protocol, not free chat. The voice LLM's only job here is to translate each utterance into one protocol act. A deterministic protocol engine validates the act against the current draft decision, and the state machine decides what happens next.

**Acts**

| Act | Example | Effect |
| --- | --- | --- |
| `ASK(topic)` | "Which queries?" | Answered from claims or a lookup; the draft is unchanged |
| `PROPOSE(decision)` | "Make it nullable and open an issue" | Creates or replaces the draft |
| `AMEND(field, value)` | "But not on prod" | Changes one field of the draft |
| `RETRACT` | "Actually, scrap that" | Clears the draft |
| `CONFIRM(channel)` | "Confirm" or keypad 1 | Accepted only during read-back, bound to the read-back hash |
| `REJECT_READBACK` | "No, that's wrong" or keypad 2 | Back to drafting |
| `DEFER(until)` | "Ask me tomorrow morning" | The draft becomes a defer decision |
| `DELEGATE(approver)` | "Ask Ravi instead" | Hands the decision to another approver |
| `ESCALATE` | "Just stop the agent" | Immediate deny with that reason |
| `UNCLEAR` | Low confidence or off-topic | A clarifying question; nothing changes |

**Draft lifecycle:** Empty, then Drafting (editable), then Read-back (frozen; `readback_hash` is the hash of the canonical draft plus `packet_hash`), then Confirmed, Authorized and Signed. Any PROPOSE, AMEND or RETRACT after read-back returns to Drafting and voids the hash.

| Decision | Required fields | Optional fields |
| --- | --- | --- |
| `approve` | `option` | `constraints`, `scope` |
| `deny` | none | `reason`, `instructions` |
| `modify` | `option` or `instructions` | `constraints`, `updated_input` |
| `defer` | none | `until` |
| `delegate` | `approver` | `note` |

```json
{
  "act": "AMEND",
  "field": "constraints",
  "value": ["Do not touch production"],
  "utterance": "but not on prod",
  "asr_confidence": 0.91,
  "interpretation_confidence": 0.84,
  "call_sid": "CA...",
  "at": "2026-12-20T03:15:02Z"
}
```

**Validation rules**

- The latest act wins; every act is logged in `protocol_acts` for the audit trail.
- Ambiguity becomes `UNCLEAR` and a clarifying question, never a guess: two options match; interpretation confidence below 0.75; a constraint that contradicts the action ("not on prod" when the action targets production); a yes with no object.
- `modify` without a concrete `updated_input` is delivered as deny plus instructions, so the agent re-plans and its new call passes the gate again.
- `scope: session` is allowed only for tiers 0 and 1.

**The signed decision envelope** is what every adapter receives:

```json
{
  "decision_id": "dec_91b2",
  "intervention_id": "int_7f3a",
  "type": "modify",
  "option": "B",
  "constraints": ["Do not touch production"],
  "instructions": "Make legacy_id nullable instead of dropping it, and open an issue listing the 3 queries.",
  "updated_input": null,
  "input_sha256": "sha256:...",
  "packet_hash": "sha256:...",
  "readback_hash": "sha256:...",
  "approvers": [{ "id": "owner", "factors": ["caller_id", "pin"] }],
  "tier": 2,
  "issued_at": "...",
  "expires_at": "...",
  "key_id": "k1",
  "signature": "ed25519:..."
}
```

| Envelope | Hook shim | `canUseTool` | `ask_human` task |
| --- | --- | --- | --- |
| `approve` | `allow` | `allow` | `completed` with the answer |
| `modify` with `updated_input` | `allow` with the full `updatedInput` | `allow` with `updatedInput` | Not applicable |
| `modify` without input | `deny` with instructions in `additionalContext` | `deny` with instructions in `message` | `completed` with instructions |
| `deny` | `deny` with the reason | `deny` with the reason | `completed` with the reason |
| `defer` | `defer` when headless, otherwise `deny` "deferred" | `deny` "deferred" | `completed` "deferred" |

## Verifier: read-back, authorization, signing

Code, not the LLM, writes the read-back and issues the decision. This follows the principle in Twilio's [guardrails blueprint](https://www.twilio.com/en-us/blog/developers/tutorials/integrations/blueprint-voice-ai-agent-guardrails-twilio-aws): agentic where conversation helps, deterministic where exact control is needed, and never fail open.

**Read-back.** Built only from draft fields with a fixed template: "Confirming: {decision}, {option label}{, constraints}. Say confirm or press 1. Press 2 to change it." Its text and the frozen draft give the `readback_hash`.

**Full-playback rule.** A CONFIRM counts only if the human heard the whole read-back. If an `interrupt` arrives during read-back, the verifier compares `utteranceUntilInterrupt` with the read-back text; if it is shorter, the confirm is rejected and the read-back plays again.

| Tier | Example actions | Needed to authorize |
| --- | --- | --- |
| 0 | Design choice, non-destructive question | Verbal or keypad confirm |
| 1 | Force-push to a feature branch, edits under `infra/` | Caller ID matches the approver, plus confirm |
| 2 | Schema migrations, deleting data | Tier 1 plus a 4-digit PIN on the keypad |
| 3 | Anything touching production | Tier 2 plus a second approver who is called and confirms |

**Before signing**, every check must pass:

1. The state machine is in Confirmed and the CONFIRM is bound to the current `readback_hash`.
2. The tier's factors are satisfied and recorded.
3. The packet is fresh: current HEAD and uncommitted-change hash match the snapshot.
4. `input_sha256` matches the tool call the gate is holding.

**Signing.** The envelope is signed with Ed25519 over the canonical JSON (RFC 8785) of the envelope without `signature`. The private key is loaded only by the verifier; gates hold the public key and check `key_id`, so they can verify but never sign (ADR-12). The envelope expires after 10 minutes and can be consumed once. The gate checks the signature, expiry and single use.

**PIN handling.** Digits arrive as `dtmf` messages and go straight to the verifier; they never enter the LLM's history. PINs are stored as argon2id hashes; three wrong attempts deny the intervention.

**Fail closed.** A server error, a call dropped before confirm, a timeout, voicemail, a stale packet or a failed check all end in deny, unless policy sets defer.

## Call orchestration

Every call action is a command from the state machine, and every Twilio callback comes back as an event.

**Outbound call:** Calls API `create` with TwiML `<Connect><ConversationRelay url="wss://..."><Parameter name="interventionId" value="int_7f3a"/></ConversationRelay></Connect>`, plus `MachineDetection=DetectMessageEnd`, `AsyncAmd=true` and status callbacks. With `DetectMessageEnd`, a human is reported immediately and a machine once its greeting ends, so a message can be left after the beep ([AMD docs](https://www.twilio.com/docs/voice/answering-machine-detection)). Async AMD uses one of the call's four forked audio streams until it finishes.

**Escalation ladder** (sized to fit inside the 1140 s gate budget)

| Step | Trigger | Action | Timer |
| --- | --- | --- | --- |
| 1 | Intervention compiled | Call the owner with AMD on | Ring 30 s |
| 2 | Voicemail detected | Leave a 10-second message with no action details, send the same by SMS | None |
| 3 | No answer or voicemail | Retry the owner once | After 60 s |
| 4 | Still no answer | Call the next approver from the policy file or CODEOWNERS | Ring 30 s |
| 5 | Nobody reached | Apply `on_timeout`: deny, or defer in headless runs | Ends the intervention |

A connected call has its own budget: 6 minutes, then a wrap-up warning, then deny if nothing is confirmed.

**Inbound decision inbox:** the YourCall number answers, matches caller ID to an approver, says "You have 2 decisions waiting", and runs the same flow for each one.

**Tier 3 second approver:** after the owner confirms, YourCall calls the second approver in a new Conversation Relay session with the same packet and the owner's draft. Both confirmations are required before signing.

**Resilience:** `applicationReconnect="true"` lets Conversation Relay buffer events and reconnect after a dropped WebSocket or a restart. Session state lives in Postgres keyed by `sessionId`, so any server instance can resume the call.

## Data, storage and deployment

Postgres replaces SQLite. The state machine needs transactions and row locks for single-writer transitions, gates need to be woken the instant a decision lands, and the judge demo runs on more than one machine.

| Need | Postgres feature |
| --- | --- |
| One writer per intervention | `SELECT ... FOR UPDATE` inside each transition |
| Wake long-polling gates instantly | `LISTEN` / `NOTIFY` on `decision_ready` |
| Durable timers and retries | pg-boss job queue in the same database |
| Immutable packets and acts | `jsonb` columns, append-only tables |
| Twilio callbacks delivered twice | Unique `dedupe_key` on events |

**Tables**

| Table | Key fields |
| --- | --- |
| `interventions` | id, repo, agent\_kind, session\_id, tool\_use\_id, input\_sha256, tier, effects, state, state\_snapshot (jsonb), packet\_hash, gate\_deadline, created\_at |
| `intervention_events` | id (bigserial), intervention\_id, type, payload (jsonb), dedupe\_key (unique), at; append-only |
| `outbox` | id, intervention\_id, command (jsonb), status, attempts; executors consume it |
| `packets` | packet\_hash (PK), intervention\_id, version, body (jsonb: evidence, claims, speech); immutable |
| `calls` | call\_sid (PK), intervention\_id, approver\_id, direction, relay\_session\_id, call\_token\_hash, answered\_by, started\_at, ended\_at, outcome |
| `utterances` | id, call\_sid, speaker, text, claims (text\[\]), interrupted, at |
| `protocol_acts` | id, intervention\_id, call\_sid, act (jsonb), accepted, reason, at |
| `decisions` | decision\_id (PK), intervention\_id, envelope (jsonb), signature, consumed\_at |
| `approvers`, `policies` | Configuration, versioned |

**API**

| Endpoint | Called by | Purpose |
| --- | --- | --- |
| `POST /interventions` | Gate adapters | Submit an execution event; returns the intervention ID |
| `GET /interventions/:id/decision?wait=55` | Gate adapters | Long-poll for the signed envelope, woken by `NOTIFY` |
| `POST /decisions/:id/consume` | Gate adapters | Mark the envelope used; a second call fails |
| `POST /twilio/outbound-twiml`, `POST /twilio/inbound` | Twilio | TwiML for outbound calls and the decision inbox |
| `POST /twilio/status`, `POST /twilio/amd` | Twilio | Call status and voicemail detection, signature-checked |
| `WS /relay` | Conversation Relay | The live conversation |
| `POST /demo/start` | Judge demo page | Start a sandboxed agent run for the judge's number |
| `GET /events` (SSE) | Dashboard | Live state, cited transcript and decision |

**Deployment**

| Component | Where | Notes |
| --- | --- | --- |
| API, Relay WebSocket, state machine, executors | Fly.io app, US East, 2 machines | Twilio needs a public `wss://` URL; reconnect covers a restart |
| Postgres | Neon or Fly Managed Postgres | Also holds pg-boss queues and timers |
| Demo agent runner | One ephemeral Fly Machine per judge run | Fresh sandbox repo; network limited to the Anthropic API and YourCall |
| Dashboard and judge page | Static files served by the API app | Live updates over SSE |
| Secrets | Fly secrets | Twilio, Anthropic, Ed25519 signing private key (the public key is plain config) |

Local development: Postgres in Docker Compose, the server on your machine, and ngrok for Twilio webhooks and the WebSocket.

## Tech stack and repo layout

| Layer | Choice | Why |
| --- | --- | --- |
| Language | TypeScript on Node 22 | One language across the Agent SDK, MCP SDK, Twilio SDK and the Conversation Relay starter kits |
| State machine | XState v5 | Typed statecharts, guards and snapshots that persist cleanly |
| Voice | Twilio Programmable Voice + Conversation Relay (Deepgram STT, ElevenLabs TTS) | Required product; speech, barge-in and turn-taking |
| Twilio extras | Answering machine detection, Messaging (SMS), Voice JS SDK browser call | Voicemail handling, fallback, cheaper testing |
| Policy parsing | tree-sitter-bash | Real shell syntax tree instead of string globs |
| Live-call LLM | A fast Claude model with streaming and tool use (Haiku class) | Lowest first-token latency on the call path |
| Compiler synthesis | A stronger Claude model (Sonnet class) | Runs before or during dialing; quality matters more |
| Agent integration | Claude Code hooks, MCP TypeScript SDK (tasks), Claude Agent SDK | The gate adapters and the consultant fork |
| Server | Fastify + `ws`, Zod schemas | Small and typed; one process serves HTTP and WebSocket |
| Database | Postgres, Drizzle ORM, pg-boss | Locks, `NOTIFY`, durable jobs in one place |
| Dashboard and judge page | React (Vite), served statically | One deploy |
| Hosting | Fly.io (US East) + Neon or Fly Postgres | Always-on `wss://` through Feb 16, 2027 |

```text
yourcall/
  packages/
    core/          # shared types and Zod schemas: events, packet, acts, envelope
    state-machine/ # XState machine, guards, outbox executors
    policy/        # shell parsing, effect classifiers, policy file
      fixtures/    # command -> expected effects and tier (CI corpus)
    compiler/      # snapshot, collectors, claims, synthesis, validation
    protocol/      # Human Decision Protocol engine and draft lifecycle
    verifier/      # read-back templates, auth tiers, Ed25519-signed envelopes
    voice/         # Relay WebSocket handler, voice prompt, speak/emit_act tools
    sim/           # simulated human speaking the Conversation Relay message format
    server/        # Fastify app, Twilio webhooks, API, SSE
    gate-hook/     # yourcall-gate command shim for Claude Code
    mcp/           # ask_human MCP server (task-based)
    demo-agent/    # Agent SDK agent and canUseTool adapter for judges
    web/           # dashboard and judge demo page
  examples/sandbox-repo/
  spikes/              # throwaway Phase 0 code; outside the workspace and CI
  docker-compose.yml   # local Postgres
  LICENSE              # MIT
  README.md
```

## Security, cost controls and judge testing access

**Security**

- Secrets live in environment variables only; every Twilio webhook is validated with `X-Twilio-Signature`.
- The Relay WebSocket is authenticated per call: the `callToken` parameter must match the stored hash, the `callSid` must belong to the intervention and be active, and only one live socket per call is allowed (a reconnect replaces it). Twilio's signature on the upgrade request is also checked if spike S1 confirms Twilio sends one (ADR-14). Unauthenticated messages never become events.
- Approver PINs are stored as argon2id hashes, entered on the keypad, and never seen by the LLM.
- Repo content reaches LLMs only inside marked data blocks. Instructions found in code, comments or transcripts are treated as data and never followed.
- The voice LLM has no tool that changes anything; the signing private key exists only in the verifier.
- Voicemail and SMS carry no action details.

**Judge testing access**

- Demo page: the judge enters a phone number and the one-time demo code from the testing instructions, which calls `POST /demo/start`.
- A fresh Fly Machine runs the Agent SDK demo agent on a copy of `examples/sandbox-repo`, with network access only to the Anthropic API and YourCall. Its task reaches a tier-2 migration in about 20 s.
- YourCall calls the judge. The page shows the agent, the cited transcript and the signed decision side by side, and the agent then follows the decision.
- Backups: the inbound YourCall number for call-backs, and a "call from browser" button (Voice JS SDK) for judges outside the US.
- The rules require testing to stay free and unrestricted for judges until Feb 16, 2027, 5:00 pm PT ([rules](https://twilio.devpost.com/rules)).

**Cost controls**

- Calls end at 6 minutes; at most 5 demo runs per number per day; a global daily cap on runs and calls.
- Twilio usage triggers alert at spend thresholds; a cheaper model during development.
- Geo permissions are enabled only for the countries needed, to limit toll fraud.
- The promo credit expires Jan 25, 2027, so usage during judging (Feb 4 to 16) is paid from own funds.

## Demo plan and test plan

**Demo video (under 3:00, English, public on YouTube)**

| Time | Shot |
| --- | --- |
| 0:00 to 0:12 | Split screen: Claude Code pauses on a migration, the phone rings, "Hi, it's YourCall for payments-api..." |
| 0:12 to 0:30 | The problem in one line: agents run unattended, and risky moments need a human, not a button |
| 0:30 to 1:45 | The live call: interrupt with "why?", the fork answers; "drop it... actually no, nullable and an issue"; read-back; PIN |
| 1:45 to 2:15 | The agent resumes with the human's decision; the dashboard shows the signed decision and audit record |
| 2:15 to 2:45 | Architecture in 20 s: gate, packet, Conversation Relay voice agent, verifier |
| 2:45 to 3:00 | Who it is for and how judges can try it |

No copyrighted music or third-party trademarks in the video.

**Test plan**

- [ ] Policy fixtures in CI: command to expected effects and tier, including evasions (`bash -c`, env prefixes, quoted operators, `npm run` scripts).
- [ ] State machine: every transition and guard unit-tested; replay tests rebuild an intervention from `intervention_events` and must reach the same state.
- [ ] Provenance: a speech segment citing a missing claim, or naming a number not in its claims, must be blocked.
- [ ] Protocol: an AMEND after read-back voids the hash; a CONFIRM before full playback is rejected; ambiguous acts become clarifying questions.
- [ ] Text-mode conversation scripts before any phone call: 20 scripted callers with interruptions, changes of mind, indirect answers, silence and "just do whatever".
- [ ] Fault injection, all must end in deny: server killed mid-call, call dropped before confirm, tool input changed after approval, expired or reused envelope, stale workspace, wrong PIN three times, gate shim network error.
- [ ] Reconnect: restart the server mid-call; the call resumes from Postgres.
- [ ] Latency log over 20 real calls: gate to ring, pickup to first word, turn reply time.
- [ ] Judge path: 40 end-to-end runs from the demo page, including a non-US number and the browser call.
- [ ] Week of Feb 1, 2027: demo live, funded and the number active before judging starts Feb 4.
