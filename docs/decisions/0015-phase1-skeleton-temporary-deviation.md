# ADR-15: Phase 1 walking skeleton may skip read-back and PIN (temporary)

| | |
| --- | --- |
| **Status** | Accepted 2026-12-06, temporary: expires when Phase 2 step 2.6 (Verifier) passes |
| **Date** | 2026-12-06 |
| **Resolves** | I-14 (and I-15) |
| **Affects** | AR-6.5, AR-7.1, AR-7.2, AR-7.3, AR-7.6; `server`, `verifier`, `demo-agent` |

## Context

The Phase 1 slice approves a sandbox migration with "Press 1 to allow, 2 to deny". A migration is tier 2, so the ARD requires a template read-back with `readback_hash` (AR-7.1), the full-playback rule (AR-7.2), and caller ID plus PIN (AR-7.3). The skeleton has none of these. CLAUDE.md says any deviation from the spec needs an ADR first.

Separately, Phase 1 says the server "handles `setup`, `dtmf` and `end`", but ARD §9.1 lists `end` as a message the app *sends*. The skeleton must detect call end some other way (I-15).

## Decision

The skeleton may authorize with a single keypad press, under these limits:

1. **Sandbox only.** The skeleton path is enabled only when `YOURCALL_MODE=skeleton`. The server refuses to start in that mode unless `NODE_ENV` is not `production` and the gate request's `cwd` is inside `examples/sandbox-repo`. Any other request is denied.
2. **Fail closed is not relaxed.** No envelope, a bad signature, expiry, an input-hash mismatch, a hang-up, silence, or a server crash all still deny. These are the Phase 1 exit check.
3. **Real envelope shape.** The skeleton signs a real `DecisionEnvelope` (ADR-12) with `tier: 2`, a real `input_sha256`, `packet_hash` = hash of the fixed template text, `readback_hash` = hash of the spoken prompt, and `approvers[0].factors = ["skeleton_dtmf"]`. The gate accepts `skeleton_dtmf` only when it is also in skeleton mode.
4. **Only keypad.** Only `dtmf` digits `1` and `2` are acted on; any other input, or speech, is ignored. No LLM is in the loop, so nothing can reach the signer except the digit.
5. **Call end.** End is detected from the `POST /twilio/status` callback (terminal `CallStatus`) and from the WebSocket closing. Either one, before a `1`, means deny. The server *sends* `end` to hang up after a decision.
6. **Expiry.** When step 2.6 lands, `skeleton` mode, the `skeleton_dtmf` factor and this code path are deleted in the same change, and this ADR is marked Superseded.

## Alternatives considered

| Option | Why not |
| --- | --- |
| Build read-back and PIN in Phase 1 | Pulls Phase 2's verifier forward and delays proving Twilio, ngrok and the gate, which is the point of the skeleton |
| Treat the sandbox migration as tier 0 | Hides the deviation inside policy; tier 2 should stay tier 2 everywhere |
| No ADR, just a TODO | Violates CLAUDE.md, and TODOs survive into the demo |

## Consequences

- Phase 1 proves the risky integration paths in days.
- A tier-2 action is briefly approvable with one keypress, but only on the sandbox repo outside production, and the gate rejects the factor otherwise.
- There is a clear removal point, enforced by a test.

## Doc changes on acceptance

- Plan Phase 1 step 5: "handles `setup`, `dtmf` and `end`" → "handles `setup` and `dtmf`; detects call end from the status callback and socket close; sends `end` to hang up".
- Plan Phase 2 step 2.6 "Done when": add "skeleton mode and the `skeleton_dtmf` factor are removed (ADR-15)".

## Tests

- `ADR-15: skeleton mode refuses to start with NODE_ENV=production`
- `ADR-15: skeleton request outside examples/sandbox-repo is denied`
- `ADR-15: gate rejects a skeleton_dtmf envelope when not in skeleton mode`
- `QA-1: hang-up, socket close or server kill before keypad 1 ends in deny`
- After step 2.6: `ADR-15: the string skeleton_dtmf does not appear in packages/` (static check)
