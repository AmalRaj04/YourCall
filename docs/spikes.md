# YourCall — Spike findings (Phase 0)

Each spike records: question, method, result, decision, and the spec or ADR changes it caused. Spike code lives in `spikes/` and is deleted at the end of Phase 1 (ADR-13).

| Spike | Status |
| --- | --- |
| S1: Relay echo call | **Done** 2026-12-10: call reached the local WebSocket through ngrok; setup 366 ms after answer |
| S2: barge-in setting | **Done**: with `reportInputDuringAgentSpeech="none"`, interrupting speech still arrived as a `prompt`. Spec unchanged |
| S3: config mid-call | **Answered (retest 2026-12-10)**: `config` changes are applied and confirmed by Twilio, and `interruptible` works. But with `reportInputDuringAgentSpeech: dtmf`, speech **still arrived as a prompt while the agent was speaking**. Safety gap for the read-back: see I-21 |
| S4: session fork | **CLI path done** 2026-12-10: a read-only fork started from inside a `PreToolUse` hook answered in 3.8 s while the parent waited; parent transcript untouched. The fork sees the pending call as "interrupted", so its prompt must name the action. SDK path still waits on credit (S6 part 2) |
| S5: MCP tasks | **Done** 2026-12-10: Claude Code 2.1.339 accepts 2026-07-28 MCP tasks; the result arrives as a background-task notification and Claude answers in a new turn |
| S6: Claude through OpenRouter | Part 1 run 2026-12-10 (3/4 pass); part 2 blocked: OpenRouter account has $0 credit |

---

## S1–S3: one Conversation Relay call (2026-12-10)

**Method.** `spikes/s1-relay-echo/run.ts`: a local HTTP + WebSocket server on port 8080 behind `ngrok http 8080` (free tier, India). One outbound call from the US Twilio number to the owner's Indian mobile, TwiML `<ConversationRelay url="wss://…/relay" dtmfDetection="true" interruptible="any" reportInputDuringAgentSpeech="none">` with `<Parameter name="spike" value="s1"/>`. The server echoes prompts, and keypad 5 plays a long sentence to talk over, 9 sends `config`, 0 sends `end`. Every status callback and WebSocket message was timestamped.

### S1: does it work, and how fast?

**Result: yes.** Timeline (ms after `calls.create`):

| Event | ms |
| --- | --- |
| API returned | 1,061 |
| `initiated` | 1,394 |
| `ringing` | 3,642 |
| `in-progress` (owner picked up) | 7,596 |
| WebSocket upgrade | 7,653 (57 ms after answer) |
| `setup` message | 7,962 (366 ms after answer) |
| greeting text sent | 7,962 (same ms as `setup`) |

- **QA-8 (ring within 10 s of the gate):** the phone rang 3.6 s after the API call, leaving about 6 s for gate + compile within the budget.
- **QA-9 (first audio ≤ 1.5 s after pickup):** our first text left the server 366 ms after answer. TTS time on Twilio's side isn't visible to the server; the owner's impression of the delay is recorded below.
- `setup` carried `customParameters: {"spike":"s1"}` and `callStatus: "IN_PROGRESS"`, as documented.
- Every status callback validated with `X-Twilio-Signature` over `https://<host>/status`.
- The app-sent `end` closed the socket with code 1000, then the call completed.
- STT was accurate on an Indian mobile line ("Hello. My name is Amal Raj." transcribed exactly).

**WebSocket handshake signature (ADR-14 step 2): answered.** The upgrade request carries `X-Twilio-Signature`, and it validates with `twilio.validateRequest(authToken, signature, "wss://<host>/relay", {})`, the exact `wss://` URL with path and **no** trailing slash (the `/relay/` and `https://` forms did not validate). ADR-14's step 2 applies as written: validate the upgrade, plus the per-call token.

### S2: is barge-in delivered with `reportInputDuringAgentSpeech="none"`?

**Result: yes.** During the long sentence the owner talked over it: Twilio sent `interrupt` (`utteranceUntilInterrupt` = the part already spoken, `durationUntilInterruptMs` 13,774), then the interrupting utterance arrived as a normal `prompt` 1.7 s later. A second `interrupt` followed when the echo reply was itself talked over. **Decision:** keep the Spec's conversation-phase setting (`interruptible: any`, `reportInputDuringAgentSpeech: none`); the `speech` fallback isn't needed.

### S3: does `config` change settings mid-call?

**Result: partly.** After keypad 9 the server sent `{"type":"config","session":{"interruptible":"dtmf","reportInputDuringAgentSpeech":"dtmf"}}`. Twilio returned no `error` (so both field names and values were accepted). On the next long sentence the owner talked over it again and **no `interrupt` arrived**: the `interruptible` change took effect. A `prompt` did arrive 18.6 s after the sentence started, which is roughly when the sentence ended, so it may have been speech after playback rather than speech reported during it. Whether `reportInputDuringAgentSpeech` changed is **inconclusive**. The owner confirmed by ear that this second long sentence **played to the end without being cut off**, which confirms the `interruptible` change. Next: repeat with a sentence whose length is known, and subscribe to `events` for `configUpdated` to read back the applied settings.


### S3 retest: does `reportInputDuringAgentSpeech` suppress speech? (2026-12-10)

**Method.** `spikes/s1-relay-echo/s3.ts`. TwiML started with `interruptible="none" reportInputDuringAgentSpeech="none" events="config-updated"`, so the agent was never cut off. Each round sent a `config`, then a 20-number countdown (about 18 s of speech). The owner said a word at "three" and pressed 7 at "ten". Times are from the start of each round.

| Round | Setting sent (Twilio confirmed via `info` / `configUpdated` at +0.3 s) | Speech during countdown | Keypad 7 during countdown |
| --- | --- | --- | --- |
| 1 | `reportInputDuringAgentSpeech: speech` | "Apple." arrived as a `prompt` at **+7.5 s** (expected) | not tested: the owner said "seven" aloud instead of pressing it, and that speech arrived as a `prompt` "7." at +11.2 s, mid-countdown (consistent with `speech` reporting) |
| 2 | `reportInputDuringAgentSpeech: dtmf` | **"Mango." arrived as a `prompt` at +7.8 s, mid-countdown (NOT expected)** | `dtmf` 7 arrived at **+9.9 s** (expected) |

**Result.**

1. `config` changes are applied immediately and confirmed: with `events="config-updated"`, Twilio sends `{"type":"info","name":"configUpdated","value":{"session":{"reportInputDuringAgentSpeech":"dtmf"}}}` about 0.3 s later. Values come back as strings.
2. Switching to `dtmf` delivered a keypad press during agent speech (round 2). Whether `speech` holds keypad presses back (round 1) wasn't tested, because no key was pressed in that round.
3. **Switching to `dtmf` did not stop speech prompts during agent speech.** "Mango" was delivered while the countdown was still playing, with no `interrupt` (because `interruptible` was `none`). Whether this is how `reportInputDuringAgentSpeech` behaves with `interruptible="none"`, or only when it's changed mid-call, isn't known. A call with `dtmf` set in the TwiML from the start would tell the two apart.
4. On connect, Twilio reported the applied defaults: ElevenLabs voice `UgBBYS2sOqTuMpoF3BR0`, Deepgram `nova-3-general`, `speechTimeout` `auto`, `echoPromptFiltering` false.

**Decision.** YourCall cannot rely on Twilio to suppress speech during the read-back. The server must enforce it (the Implementation Plan's S3 fallback, "server-side filtering"): track whether the agent is still speaking, and during Read-back and Authenticating drop or reject any `prompt` that arrives before playback has finished. This matters for safety, not just tidiness: the full-playback rule (AR-7.2) is built on `interrupt` messages, and with `interruptible: dtmf` a spoken "confirm" during the read-back arrives as a plain `prompt` with **no** `interrupt`, so the current rule would not catch it. Open issue I-21; ADR needed before Phase 2.6. Twilio's `speaker-events` / `tokens-played` events may report when playback ends; check their docs before relying on them.



---

## S4: consultant fork from a PreToolUse hook, CLI path (2026-12-10)

**Question.** Can a fork of a Claude Code session be started from inside a `PreToolUse` hook while the original waits, and does it know about the action being held?

**Method.** `spikes/s4-fork/`. `run.ts` makes a temp sandbox (never this repo) with `.claude/settings.json` holding one `PreToolUse` command hook on `Bash` (`timeout: 300`, `onFailure: "block"`) and a file `stale.txt`, then runs one parent turn: `claude -p "<context: codeword OSPREY, why stale.txt is safe to remove> Run exactly: rm stale.txt" --model haiku --allowedTools "Bash(rm stale.txt)"`. `hook.ts` (while the parent waits): checks whether the transcript already holds the current turn, runs

```
claude -p "<question>" --resume <session_id> --fork-session --model haiku --output-format json \
  --settings '{"disableAllHooks": true}' --permission-mode dontAsk \
  --allowedTools Read,Grep,Glob --disallowedTools Bash,Write,Edit,NotebookEdit,WebFetch,WebSearch
```

with a clean environment (plus a recursion guard variable), then returns `deny` with the fork's answer. Uses the owner's Claude Code login; no API credit.

**Result: yes.**

| Check | Result |
| --- | --- |
| Fork starts from inside the hook while the parent is held | Yes; exit 0 |
| Fork answer time (AR-8.6 budget 8 s) | **3.8 s** with Haiku, cold start included |
| Fork gets a new session id | Yes (`0562e575…` vs parent `e62b6740…`) |
| Fork answers from the parent's history | Yes: "The codeword is OSPREY… you said the file is a leftover from the old nightly export job that was replaced last week" |
| Command held | Yes: `stale.txt` still exists after the deny |
| Parent continues normally after the hook returns | Yes: no lock or session conflict; it reported the deny and did not retry |
| Parent transcript untouched by the fork | Yes: the fork's question appears only in the fork's own `.jsonl` |
| Transcript at hook time | 30 lines; contained the user's context, but **not** the current `tool_use` (the hooks docs say the transcript "may lag") |

**Findings.**

1. **The fork sees the held call as "interrupted".** By the time the fork loaded the session, the pending `tool_use` was on disk with no result, so the fork said "the earlier attempt was interrupted before I got a result". Its answer was otherwise right. **Fix:** the fork prompt must state the held action itself (tool name and input from the hook's stdin) and say it is paused for human review, rather than relying on the transcript.
2. **Fork output must never go back to the agent.** The spike put the fork's words in the deny reason, and the parent then repeated the fork's "interrupted" confusion. In YourCall the fork's answer is evidence for the human only (`fork_answer`, spoken as `agent_assertion`); what the agent receives is only the signed envelope's reason or instructions.
3. **The fork must be launched where the session files are.** The fork reads `~/.claude/projects/…` on the developer's machine, so on the Claude Code path the gate shim (local) must start it and relay answers to the server; the server on Fly can't. This is part of open issue I-3.
4. **Fork sessions persist.** Both sessions were written to `~/.claude/projects/` (under the `/private/var/…` real path on macOS). A warm fork reused for follow-up questions needs persistence; otherwise use `--no-session-persistence` and clean up.
5. **Read-only flags.** `--disallowedTools` removes the write tools (S6 finding: `allowedTools` alone does not), `--permission-mode dontAsk` turns any prompt into a denial, and `--settings '{"disableAllHooks": true}'` stops the fork re-entering the YourCall hook.

**Decision.** The CLI fork works from the hook; keep it (AR-8.4, AR-8.6) with the prompt and flag changes above. Spec changes (fork prompt includes the held action; launched by the local shim; flags) go into an ADR with I-3 before Phase 4.

---

## Hooks docs check (I-12), 2026-12-10

From the Claude Code hooks reference (code.claude.com/docs/en/hooks):

| Claim in the Spec/ARD | Docs |
| --- | --- |
| `onFailure: "block"` | **Exists**: values `"continue"` or `"block"`, Claude Code **2.1.295+** (installed: 2.1.339). Unset means a failed or timed-out hook lets the call proceed. With `"block"`, failure blocks like exit 2 |
| Hook `timeout` 1200 s | `timeout` is in **seconds**, default 600 for command hooks; **no maximum stated**. 1200 must be tried before relying on it |
| Exit codes | 0 = JSON on stdout applies; 2 = block (stderr is the reason, stays blocked even with `allow`); other = non-blocking error unless `onFailure: "block"`; invalid JSON with exit 0 = non-blocking error |
| `permissionDecision` values | `allow`, `deny`, `ask`, `defer`; precedence **deny > defer > ask > allow** |
| `updatedInput` | Replaces the **whole** input object; ignored under `defer` |
| `defer` | Only in `-p` with a single tool call in the turn; interactive and multi-call turns ignore it with a warning. Turn ends with `stop_reason: "tool_deferred"`; resume with `claude -p --resume <id>`, the same call fires `PreToolUse` again |
| Hook stdin | `session_id`, `transcript_path`, `cwd`, `permission_mode`, `hook_event_name`, `tool_name`, `tool_input`, `tool_use_id` (plus `prompt_id`, `effort`, `scratchpad_dir`); seen as documented in S4 |
| Transcript freshness | "written asynchronously and may lag": confirmed by S4 |
| Disabling hooks for a nested `claude` | `--settings '{"disableAllHooks": true}'` (works, S4); no environment variable documented |

All Spec claims hold except the 1200 s timeout, which is unverified (no documented maximum). Phase 4 should test a hook that runs longer than 600 s with `timeout: 1200`.

---

## S5: MCP tasks in Claude Code (2026-12-10)

**Question.** Does the installed Claude Code accept task results from an MCP server (the `ask_human` design, AR-1.8, CON-12), or do we need the `get_human_answer` fallback?

**Method.** `spikes/s5-mcp-tasks/`: `server.ts` is a stdio MCP server (`@modelcontextprotocol/server` 2.5.0) with one tool, `ask_human_probe`, that answers as a task and completes 20 s later with "the codeword is HERON". `run.ts` runs the local `claude` (2.1.339, the owner's login, model `haiku`) as `claude -p --input-format stream-json --output-format stream-json` with `CLAUDE_AUTO_BACKGROUND_TASKS=1`, `--strict-mcp-config` and only that tool allowed, in a temp dir with a clean environment, and logs both sides. Cost: about $0.006 of Claude Code usage notionally, on the subscription; no API or OpenRouter credit.

**Result: yes, it works.**

| Time | What happened |
| --- | --- |
| 0 s | Claude Code opens with `server/discover` (protocol `2026-07-28`, declares `extensions["io.modelcontextprotocol/tasks"]`), then `subscriptions/listen` and `tools/list` |
| 2.7 s | `tools/call` arrives with the tasks extension in the request envelope; the server returns a `CreateTaskResult` (`resultType: "task"`, `status: "working"`, `pollIntervalMs: 2000`, `ttlMs: null`) |
| 2.8 s | Claude gets an immediate tool result: *started server-side task … moved to the background as task kd7fu5wkx … you'll receive a notification*. Claude **ends its turn** ("I'll reply when the human's answer arrives") |
| every 2 s | Claude Code polls `tasks/get`, honouring `pollIntervalMs` |
| 22.9 s | `tasks/get` returns `status: "completed"` with `result.content` |
| 22.9 s | stream emits `system/task_updated` (completed) and `system/task_notification`; Claude starts a new turn by itself and answers `CODEWORD=HERON` |

**Findings.**

1. **Tasks work on this version.** Claude Code 2.1.339 (≥ 2.1.304 required) negotiates 2026-07-28 over stdio and fully supports server-side tasks. The `get_human_answer` fallback is only needed for older clients; the server must still answer a client that doesn't declare tasks with a normal result (it does).
2. **Confirms ADR-5: MCP can't be a gate.** The moment the task is created Claude gets a tool result and keeps working (here, ends its turn). The safety gate stays on the `PreToolUse` hook.
3. **Server-side gotcha 1: use `serveStdio`.** `await mcp.connect(new StdioServerTransport())` answers `server/discover` with `-32601 Method not found`, so Claude Code silently falls back to `initialize` / 2025-11-25, where tasks don't exist (first run). `serveStdio(factory)` from `@modelcontextprotocol/server/stdio` negotiates the era and answers `server/discover` with `supportedVersions: ["2026-07-28"]` and the extension.
4. **Server-side gotcha 2: the capability is in the envelope.** On 2026-07-28 requests the SDK lifts the reserved `io.modelcontextprotocol/*` `_meta` keys onto `ctx.mcpReq.envelope` before middleware runs, so checking `params._meta` reports "not declared" (second run).
5. **No server helper for tasks.** `@modelcontextprotocol/server` 2.5.0 has an extension hook (`McpServer(…, { extensions })`, `ctx.use`, `ctx.setRequestHandler`) but no task implementation; `@modelcontextprotocol/ext-tasks` 0.2.3 is client-side only. Its `core/v2` schemas give the exact wire shapes, and the spike hand-writes `tools/call` → `CreateTaskResult`, `tasks/get`, `tasks/cancel` (about 40 lines). The Spec's "MCP TypeScript SDK (tasks)" and its package name (`@modelcontextprotocol/sdk` is the v1 line) need updating.
6. **Headless needs streaming input.** Per the Claude Code docs a one-shot `claude -p "<prompt>"` doesn't get MCP tasks; `--input-format stream-json` plus `CLAUDE_AUTO_BACKGROUND_TASKS=1` does, and the run must keep stdin open until the result arrives. Interactive sessions have tasks on by default (not tested here).

**Decision.** Keep `ask_human` as an MCP task (AR-1.8) on `@modelcontextprotocol/server` v2 with `serveStdio` and a hand-written tasks extension; keep the non-task fallback for older clients. Spec updates belong with the Phase 4 `mcp` package (record in an ADR then).

---

## S6: Claude through OpenRouter (ADR-16)

**Question.** Do the Messages API (streaming, tool use, prompt caching) and the Claude Agent SDK fork work through OpenRouter's Anthropic-compatible endpoint, which model id strings does it accept, and is first-token latency low enough for the voice path (QA-10, ≤ 1.2 s median turn reply)?

**Method.** `spikes/s6-openrouter/` (see its README).

- `pnpm messages`: lists OpenRouter's Claude slugs, probes which id strings `/v1/messages` accepts, measures first text-token latency over 20 streamed requests (`effort: low` if accepted), runs one streamed `speak` tool call, and checks `cache_read_input_tokens` on a repeated long system prompt. Pass bar for latency: p50 ≤ 800 ms, leaving room for TTS inside 1.2 s.
- `pnpm fork`: creates an Agent SDK session, forks it (`resume` + `forkSession: true`), checks the fork answers from the parent's history within 8 s, that Write/Edit/Bash are absent from its tool list, and that a write request can't create a file.
- Region: run from India now; repeat with `S6_REGION=us-east` from a US East machine before Phase 3 (the deployed server runs there).

**Result (2026-12-10, from India, model `anthropic/claude-haiku-5.5`, routing pinned to the Anthropic provider).**

| Check | Result |
| --- | --- |
| Model id accepted by `/v1/messages` | PASS: OpenRouter slug form `anthropic/claude-haiku-5.5` |
| Streaming first text token, 20 runs, `effort: low` accepted | Borderline FAIL vs the 800 ms bar: p50 834 ms, p90 1047 ms, max 1268 ms; full reply p50 1078 ms. Measured from India; the server will run in US East, so re-measure there before deciding |
| Streaming tool use (`speak`) | PASS: `stop_reason=tool_use`, valid segments with claim ids |
| Prompt caching | PASS: 19,203 tokens written, then 19,203 read on the repeat |
| Agent SDK fork (part 2) | NOT RUN: see blockers below |

Cost of part 1: $0.0033.

**Blockers found running part 2**

1. **Host credentials leak into a child Claude Code.** Run from a shell inside the Claude desktop app, the Agent SDK's subprocess inherited host variables (`CLAUDECODE`, `CLAUDE_CODE_SDK_HAS_HOST_AUTH_REFRESH`, host session and messaging-socket variables) and authenticated with the host's own sign-in; OpenRouter rejected it (401, "not an OpenRouter API key"). **Fix:** pass `Options.env` as a clean, minimal environment (PATH, HOME, TMPDIR, LANG, the three `ANTHROPIC_*` variables, model pins). This is also least privilege for the fork: it never sees Twilio, database or signing secrets. Applied in `fork.ts`.
2. **The OpenRouter account has no credit.** The key's $50 is only its spending cap; the account shows `total_credits: 0`, `is_free_tier: true`, balance −$0.0033. OpenRouter let the first tiny requests through, then refused the fork (402: Claude Code reserves up to 128,000 output tokens per request and the balance can't cover it). **Fix for later:** `CLAUDE_CODE_MAX_OUTPUT_TOKENS=1024` in the fork env (added; the variable name still needs checking against the Claude Code docs). No further paid calls until credit exists.
3. **Model pinning.** Claude Code may use several model slots (main, background "small fast", subagents). The fork env pins all of them (`ANTHROPIC_MODEL`, `ANTHROPIC_SMALL_FAST_MODEL`, `ANTHROPIC_DEFAULT_{HAIKU,SONNET,OPUS,FABLE}_MODEL`, `CLAUDE_CODE_SUBAGENT_MODEL`) to one cheap model so nothing more expensive can run.

**Prices on OpenRouter (Anthropic provider, per million tokens, 2026-12-10).** Haiku 5.5 $0.10 in / $0.50 out; Sonnet 5.5 $2 / $10; Opus 5.5 $4 / $20; Haiku 4.5 $1 / $5. Haiku 5.5 is 20× cheaper than Sonnet 5.5 on input.

### Findings so far (from docs and building the spike)

1. **`allowedTools` does not restrict tools (affects AR-8.4, I-12).** The Agent SDK docs say `allowedTools` lists "Tools to auto-approve without prompting … This does not restrict Claude to only these tools." Tools must be removed with `disallowedTools` (a bare name such as `"Bash"` "removes the tool from Claude's context"). The Spec's fork config (`allowedTools: ["Read","Grep","Glob"]`, `permissionMode: "dontAsk"`) is therefore not read-only by construction on its own. `dontAsk` does turn any permission prompt into a denial, but write tools would still be offered. **Fix:** add `disallowedTools: ["Write","Edit","MultiEdit","NotebookEdit","Bash"]`. The spike uses this. Spec change needed (AR-8.4 and the Spec's consultant-fork section); record it with the S4 results.
2. **Inherited env vars beat `.env` (affects ADR-16).** Node's `--env-file` and `process.loadEnvFile` don't override variables already set in the shell. A shell started from Claude Code already has `ANTHROPIC_BASE_URL` (and may have auth variables), so `.env` values could be silently ignored and a token meant for one service sent to another. The spike loads the three `ANTHROPIC_*` variables from `.env` only and overrides the shell. The real config loader needs the same rule (noted in ADR-16).
3. **OpenRouter model ids.** Its models list uses slugs like `anthropic/claude-3.5-sonnet`. Which form `/v1/messages` accepts is not documented; the spike probes both slug and Anthropic-style ids.

**Decision.** Pending credit. Part 1 shows OpenRouter works for the Messages API with Haiku 5.5 (ids, streaming, tool use, caching). Still open: the fork (part 2) and the latency measurement from US East.
