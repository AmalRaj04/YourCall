# Spike S5: MCP tasks in Claude Code

Throwaway code. Not in the pnpm workspace, lint or CI. Findings are in `docs/spikes.md`.

```bash
cd spikes/s5-mcp-tasks
pnpm --ignore-workspace install
node run.ts     # headless claude (your own login, haiku) calls the task tool; ~25 s
node show.ts    # Claude-side summary of the newest transcript
```

`server.ts` is the stdio MCP server (task completes after `S5_DELAY_MS`, default 20000). Results land in `results/` (gitignored).
