# MeetStudent project memory

Apply the GitHub Flow policy below. Read [CLAUDE.md](CLAUDE.md) for the rest of the shared project memory, including engineering conventions, app-specific instructions, commands, known gaps, and ticket tracking. Read [docs/MONOREPO.md](docs/MONOREPO.md) before changing GitHub protection or CI.

## Jira first

Before implementation, humans, Codex and Claude Code must follow [the tracker guide](docs/agents/issue-tracker.md). Search Jira MS for the work, create a missing ticket under the appropriate Epic and verify its key and scope. Stop if verification is unavailable. Jira tracks work. Code on `main` establishes what has shipped to the repository.

## GitHub Flow

`main` is the only permanent local and remote branch. Use short-lived branches for features, fixes, releases and urgent work. Never commit, push, force-push, or merge locally into `main`. Every change reaches `main` through a GitHub PR with all required checks passing. Never bypass protection.

1. Check Git status and worktrees, then fetch `origin`. Start each task from the latest `origin/main` in a separate worktree. Use one primary verified Jira key per branch. Use `feature`, `fix`, `refactor`, `chore` or `docs`, then a slash, the key and a short kebab-case description, e.g. `chore/MS-109-jira-integration`. Name the worktree `MS-109-jira-integration` (parent of the checkout).
2. Implement and run the relevant checks. Write concise Conventional Commits with `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, or `ci` and an optional scope. Start every subject after the type and optional scope with that same key, e.g. `ci(jira): MS-109 validate pull requests`. Sign every commit and verify the signatures. GitHub-signed sync merges from `main` alone may use the automatic subject described in [the CI guide](docs/MONOREPO.md#jira-validation-rollout). Push the working branch when appropriate.
3. Report the branch, changes, check results and PR readiness. A proposed PR title and body are optional. Create, open or submit a PR only when the owner explicitly requests it or explicitly invokes the `pr` skill. Never invoke that skill on your own. Task completion and a branch push do not authorize a PR.
4. When authorized, open the PR against `main`. Prefer `MS-109 — Validate pull requests`. A Conventional Commit title such as `ci(jira): MS-109 validate pull requests` is also accepted. The branch key must start the description and appear exactly once in the entire title. If `main` moves, update the working branch and rerun CI. Merge through GitHub after the owner explicitly authorizes the merge and all checks pass. Prefer squash. Check that the final squash subject retains the same key. For final delivery follow the Jira marker procedure in the tracker guide. Opening a PR does not authorize merging it. Keep automatic PR creation and automatic merging disabled.
5. After GitHub confirms the merge, fetch and synchronize local `main` with `git pull --ff-only origin main`. Check both local and remote heads against the merged PR before proposing deletion. A squash merge can change commit IDs. Verify the branch's current work is incorporated before deleting either copy. Get explicit approval before deleting any existing branch. Preserve unmerged work and any worktree in use or with uncommitted changes.

## Push requests and chat closure

An instruction to send the working branch to the remote triggers the push workflow. This includes "push", "envoie en remote", and any sentence using "push" with that intent. Interpret the request in context. Questions, explanations, quotations, and prohibitions mentioning push are informational unless they also instruct an upload.

Prepare the requested work, run the relevant checks, and create signed commits when needed. Push the working branch to origin and verify that its remote head matches the intended local commit. Report the branch, commit, and check results, then archive the current chat using `set_thread_archived`. If checks or the push fail, keep the chat open and report the blocker. PR creation, merging, and branch deletion retain their explicit authorization requirements above.
