# ADR-14: Authenticate the Conversation Relay WebSocket

| | |
| --- | --- |
| **Status** | Accepted 2026-12-06 (step 2 depends on spike S1) |
| **Date** | 2026-12-06 |
| **Resolves** | I-11 |
| **Affects** | AR-7.6, AR-9.1, AR-9.3, AR-10.2, QA-1; `server`, `voice`, `state-machine` |

## Context

The Spec signature-checks every Twilio HTTP webhook (AR-10.2) but says nothing about `WS /relay`. That socket carries `prompt` and `dtmf` messages, which become protocol acts, CONFIRMs and PIN digits.

The `wss://` URL is public. If anyone can open it and send a `setup` with a guessed or leaked `interventionId`, they can confirm someone else's decision or brute-force a PIN. That is a fail-open path into the verifier.

## Decision

Every Relay connection must pass all of these checks before any message is turned into an event. Any failure closes the socket and logs the reason; it never reaches the state machine.

1. **Per-call capability token.** When the dial command builds the TwiML, it adds `<Parameter name="callToken" value="…">`. The token is 32 random bytes; only its SHA-256 is stored on the `calls` row. On `setup`, the server reads `customParameters.callToken` and compares hashes in constant time.
2. **Twilio signature on the upgrade.** If the WebSocket upgrade request carries `X-Twilio-Signature`, validate it against the `wss://` URL with the auth token, and reject on mismatch. Whether and how Twilio signs this request is **unverified**: spike S1 must record the exact header and signed URL from the official docs and a real call. If Twilio doesn't sign it, step 1 alone is the control, and the spike notes say so.
3. **Binding.** The `setup` must name a `callSid` that exists in `calls`, belongs to that `interventionId`, and is in an active call state.
4. **One live socket per call.** A second `setup` for the same `callSid` is accepted only if it has `connectionType: "reconnect"` (AR-9.3), passes steps 1 to 3, and the previous socket is closed. Otherwise it's rejected.
5. **Token lifetime.** The token is void when the call reaches a terminal status.

## Alternatives considered

| Option | Why not |
| --- | --- |
| Rely on the `interventionId` being unguessable | It's an ID, not a secret: it shows in logs, the dashboard and SSE |
| Token in the `wss://` URL query string | Query strings end up in proxy and access logs; `<Parameter>` arrives inside the encrypted session |
| Signature check only | Unverified for WebSockets (step 2), and a signature alone doesn't bind the socket to the right call |

## Consequences

- A forged or replayed socket can't produce a protocol act or DTMF event.
- Reconnects need the same token, so it's kept for the life of the call.
- The token never goes into logs or LLM context (same handling as PINs).

## Doc changes on acceptance

- Spec "Voice intervention agent → Base TwiML attributes": add `<Parameter name="callToken">`.
- Spec "Security": add "The Relay WebSocket is authenticated with a per-call token (and Twilio's signature if present)".
- ARD AR-10.2: add "The Relay WebSocket MUST be authenticated per call; unauthenticated messages MUST NOT become events."
- Spec `calls` table: add `call_token_hash`.
- Plan Phase 5 fault table: add "Forged Relay `setup` (wrong or missing token, wrong `callSid`)".

## Tests

- `AR-10.2: setup with a missing or wrong callToken is closed and emits no event`
- `AR-10.2: setup whose callSid belongs to another intervention is rejected`
- `AR-9.3: reconnect with the same token is accepted; a second non-reconnect setup is rejected`
- `AR-7.6: callToken never appears in logs` (log-capture test)

## Spike S1 result (2026-12-10)

Step 2 is confirmed on a real call: the WebSocket upgrade carries `X-Twilio-Signature`, and it validates with `twilio.validateRequest(authToken, signature, "wss://<host>/relay", {})`, the exact `wss://` URL with path and no trailing slash, and empty params. Validation is therefore required, not optional, in Phase 1. Details in `docs/spikes.md`.
