# YourCall

YourCall is a voice line between autonomous AI agents and the humans accountable for them. When a coding agent reaches a risky action, YourCall pauses it, phones its owner, explains the situation with evidence, and returns a verified, signed decision the agent must follow.

Built for the Twilio Voice AI Hackathon (Track 1). Work in progress: see [`docs/progress.md`](docs/progress.md) for the current phase.

## Requirements

- Node 22.12 or later (`.nvmrc`), pnpm 10 (`corepack enable`)
- Docker with Compose, for local Postgres

## Setup

```bash
pnpm install
cp .env.example .env          # dev defaults work for Postgres
docker compose up -d          # Postgres 17
pnpm db:migrate
```

## Commands

```bash
pnpm test                     # all packages
pnpm -F @yourcall/<pkg> test  # one package
pnpm lint && pnpm typecheck
pnpm db:generate              # after editing packages/state-machine/src/db/schema.ts
```

## Layout

13 packages under `packages/` (`core`, `state-machine`, `policy`, `compiler`, `protocol`, `verifier`, `voice`, `sim`, `server`, `gate-hook`, `mcp`, `demo-agent`, `web`). `examples/sandbox-repo` is the repo the demo agent works on. Design docs and decision records are in `docs/`.

## License

MIT
