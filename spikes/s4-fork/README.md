# Spike S4: consultant fork from a PreToolUse hook (CLI path)

Throwaway code. Not in the pnpm workspace, lint or CI. Findings are in `docs/spikes.md`.

```bash
node spikes/s4-fork/run.ts   # temp sandbox + hook; one parent turn tries rm stale.txt; uses your own Claude login (haiku)
```

The hook is written only into a temp sandbox, never into this repo. Logs land in `results/` (gitignored). Both sessions are saved under `~/.claude/projects/` (macOS: `-private-var-folders-…-s4-*`).
