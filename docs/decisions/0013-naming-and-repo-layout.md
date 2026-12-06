# ADR-13: One name (YourCall) and one repo layout

| | |
| --- | --- |
| **Status** | Accepted 2026-12-06 |
| **Date** | 2026-12-06 |
| **Resolves** | I-2 |
| **Affects** | AR-2.5, CON-3; repo setup in Phase 0; Spec "Tech stack and repo layout" |

## Context

The docs disagree on names and paths:

- The Spec's layout uses the old working name: root `interlock/`, shim `interlock-gate`, and the diagram caption "Interlock architecture". Everything else says YourCall and `yourcall-gate`.
- The PRD's FR-1 and the Spec's gate table render as `` `YourCall``-gate` `` (a formatting break).
- The Spec's layout and the Plan's Phase 0 list have 12 packages and leave out `packages/sim`, which Phase 2 needs and CLAUDE.md lists.
- The Spec puts fixtures in a root `policy/fixtures/`; CLAUDE.md puts them in `packages/policy/fixtures/`.

## Decision

1. The product, repo, binaries and npm scope all use **YourCall**: repo `yourcall`, scope `@yourcall/*`, shim binary `yourcall-gate`, config directory `.yourcall/`, env prefix `YOURCALL_`.
2. The workspace has **13 packages**, matching CLAUDE.md: `core`, `state-machine`, `policy`, `compiler`, `protocol`, `verifier`, `voice`, `sim`, `server`, `gate-hook`, `mcp`, `demo-agent`, `web`.
3. Policy fixtures live in **`packages/policy/fixtures/`**, next to the code that runs them. There is no root `policy/` directory.
4. Throwaway spike code lives in `spikes/` at the root, excluded from the pnpm workspace and CI, and is deleted at the end of Phase 1.

## Alternatives considered

| Option | Why not |
| --- | --- |
| Keep fixtures at the root | Splits one package's tests across two trees; CLAUDE.md already says otherwise |
| Leave `sim` out until Phase 2 | Phase 0's exit check is "CI green on the final package set"; adding it now costs nothing |

## Consequences

- One name in code, docs, the video and the Devpost submission.
- No behavioural change.

## Doc changes on acceptance

- Spec layout block: `interlock/` → `yourcall/`, `interlock-gate` → `yourcall-gate`, add `sim/`, drop root `policy/fixtures/`, add `spikes/`.
- Spec architecture caption: "Interlock architecture" → "YourCall architecture".
- Spec "Policy engine → Tested with fixtures": `policy/fixtures/*.yaml` → `packages/policy/fixtures/*.yaml`.
- PRD FR-1 and the Spec gate table: fix to `` `yourcall-gate` ``.
- Plan Phase 0 package list: add `sim`.

## Tests

- CI fails if `grep -ri interlock` finds a match outside `docs/` (the decision records and the progress log describe the old name) (one-line check in the lint job).
- `AR-2.5: fixture corpus loads from packages/policy/fixtures`.
