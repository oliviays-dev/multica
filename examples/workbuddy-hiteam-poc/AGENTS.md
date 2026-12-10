# WorkBuddy × HiTeam POC Instructions

These instructions apply inside `examples/workbuddy-hiteam-poc/`. Also follow the repository root `AGENTS.md`.

## Git safety

- The only allowed POC branch is `codex/workbuddy-hiteam-poc`.
- Never modify, commit, or push `main`.
- Never run an unqualified `git push`.
- Before every push, run `git branch --show-current` and `git status --short --branch`.
- If the current branch is not `codex/workbuddy-hiteam-poc`, stop immediately and do not push.
- Do not push, create a pull request, or merge any branch unless explicitly requested.
- The first push must use exactly `git push -u origin codex/workbuddy-hiteam-poc`.
- After the first successful push, the branch must track `origin/codex/workbuddy-hiteam-poc`, not `origin/main`.

The two lasting delivery rules are:

1. Use `git push -u origin codex/workbuddy-hiteam-poc` for the first push.
2. After that push succeeds, upstream points to the dedicated branch, so later `git push` commands are safe.

Normal POC development does not need either push command unless an explicit remote delivery step is requested.

## Local commands

Run these from the repository root:

```sh
pnpm -C examples/workbuddy-hiteam-poc install
pnpm -C examples/workbuddy-hiteam-poc typecheck
pnpm -C examples/workbuddy-hiteam-poc test
pnpm -C examples/workbuddy-hiteam-poc build
pnpm -C examples/workbuddy-hiteam-poc start
```

Use the narrowest relevant check while iterating. Run typecheck, tests, and build before delivery when code changes affect runtime behavior.

The standalone package is intentionally outside the root `pnpm` workspace. Do not add it to `pnpm-workspace.yaml`, Turbo, or the root lockfile without an explicit scope change.

Build artifacts are `dist/index.js` and `dist/task-card.html`. WorkBuddy launches the former over stdio; the latter is the MCP App task card.

Never put a HiTeam PAT in MCP configuration, `.env` files, command arguments, tests, fixtures, or repository files. The runtime reads its PAT from macOS Keychain.
