# ADR-12: Sign decision envelopes with Ed25519, not HMAC

| | |
| --- | --- |
| **Status** | Accepted 2026-12-06 |
| **Date** | 2026-12-06 |
| **Resolves** | I-1 |
| **Affects** | AR-1.4, AR-1.6, AR-7.5, AR-10.2, QA-1, QA-2, QA-3; `verifier`, `gate-hook`, `demo-agent`, `core` |

## Context

The Spec and ARD sign envelopes with HMAC-SHA256 (AR-7.5) and require the gate adapters to verify that signature before allowing (AR-1.4, AR-1.6). They also require that the signing key is loaded only by the verifier (AR-10.2, CLAUDE.md rule 5).

HMAC is symmetric: whoever verifies must hold the same key that signs. So the gate shim (on the developer's laptop) and the `canUseTool` adapter (on the demo runner) would both need the signing key, and anyone who can read that key can forge an `allow`. The two requirements can't both hold with HMAC.

## Decision

1. Envelopes are signed with **Ed25519** using `node:crypto` (`generateKeyPairSync('ed25519')`, `sign(null, …)`, `verify(null, …)`). No new dependency.
2. The **private key** is loaded only by `packages/verifier`, from `YOURCALL_SIGNING_PRIVATE_KEY` (PKCS#8 PEM). A lint rule or test fails if any other package reads that variable.
3. The **public key** is distributed to gates as configuration (`YOURCALL_SIGNING_PUBLIC_KEY`, SPKI PEM). It isn't secret.
4. The signature covers the canonical JSON (RFC 8785 JCS) of the envelope with `signature` removed. The field becomes `"signature": "ed25519:<base64url>"`, and the envelope gains `key_id` so keys can be rotated.
5. The envelope's `schema_version` is bumped; gates reject any other algorithm prefix or unknown `key_id` (fail closed).
6. The rest of AR-1.4 is unchanged: gates still check expiry, single use (consume API) and `input_sha256`.

## Alternatives considered

| Option | Why not |
| --- | --- |
| Keep HMAC and give gates the key | Breaks AR-10.2; a leaked laptop config lets anyone forge approvals |
| Gate asks the server "is this valid?" | The gate then trusts an unsigned network reply, so a spoofed server or proxy can answer "yes"; the signature adds nothing |
| A second HMAC key per gate, server re-signs | Two keys to manage, and the server-side re-signer is a second holder of signing power, breaking rule 5 |
| JWT/JWS library (EdDSA) | Works, but adds a dependency and algorithm-negotiation footguns for no gain over 20 lines of `node:crypto` |

## Consequences

- Gates can verify without being able to sign. A compromised gate config can't forge an approval.
- Key rotation needs `key_id` and a list of accepted public keys in gate config.
- Signatures are 64 bytes; verification cost is negligible.
- Docs that say "HMAC" must change (below).

## Doc changes on acceptance

- Spec "Verifier → Signing": "HMAC-SHA256 under a server key" → "Ed25519; private key only in the verifier, public key in gate config".
- Spec envelope example: `"signature": "ed25519:..."`, add `"key_id"`.
- Spec gate "Checks at the gate": "verifies the HMAC" → "verifies the Ed25519 signature".
- ARD AR-1.4, AR-7.5: replace HMAC with Ed25519. AR-10.2: "The signing **private** key MUST be loaded only by the verifier."
- PRD FR-21 and NFR Integrity: "HMAC-signed" → "signed (Ed25519)".
- CLAUDE.md "Architecture rules" rule 5 already says "Only `packages/verifier` loads the signing key"; add "(private key)".
- `.env.example`: both variables as placeholders.

## Tests

- `AR-7.5: envelope signed by verifier verifies with the public key`
- `AR-1.4: envelope with one changed field fails verification and the gate denies`
- `AR-1.4: envelope with an unknown key_id or a non-ed25519 prefix is denied`
- `AR-10.2: no package other than verifier reads YOURCALL_SIGNING_PRIVATE_KEY` (static check)
