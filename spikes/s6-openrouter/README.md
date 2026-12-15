# Spike S6: Claude through OpenRouter (ADR-16)

Throwaway code. Not in the pnpm workspace, lint or CI. Findings go in `docs/spikes.md`.

## Setup

Add these lines to the repo-root `.env` (never commit it):

```bash
OPENROUTER_BASE_URL=https://openrouter.ai/api
OPENROUTER_API_KEY=<your OpenRouter key>
```

The spike maps these onto `ANTHROPIC_BASE_URL` / `ANTHROPIC_AUTH_TOKEN` inside its own process and blanks `ANTHROPIC_API_KEY`, so your Anthropic key is never sent to OpenRouter.

In OpenRouter, restrict routing to the Anthropic provider and set a credit limit.

```bash
cd spikes/s6-openrouter
pnpm --ignore-workspace install
pnpm messages     # model ids, latency (20 streamed runs), streaming tool use, prompt caching
pnpm fork         # Agent SDK fork: answers from history, write tools removed
```

Optional: `S6_RUNS=5` for a cheaper latency run, `S6_REGION=us-east` when run from a US East machine, and `YOURCALL_VOICE_MODEL`, `YOURCALL_SYNTH_MODEL` or `YOURCALL_FORK_MODEL` to pin a model id.

Cost: a full `messages` run is about 30 small requests plus two with a long cached system prompt; `fork` is a few short Agent SDK turns. Expect well under a dollar.
