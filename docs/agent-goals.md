# Agent goals

This file is the source of truth for an agent goal in this repo. Product behavior stays in the rest of [AGENTS.md](../AGENTS.md).

## Lane

Work only on `dev`. If the session is on another branch, switch to `dev` and do not commit there. If `dev` does not exist, create it once from `origin/main`. If `origin/dev` exists, use it; do not recreate it.

Commit only files this goal changed. Do not stage unrelated dirty or untracked files. Push `origin/dev` and set that upstream on the first push. Git actions on `dev` are unrestricted; on `main`/`master` ask the user before commit, push and pull request actions.

Do not tag, release, or merge into `main`. Do not open a pull request to start Checks. A push to `dev` starts the existing Checks workflow. Do not add branch protection.

## One goal

One named objective: one observable behavior change, or the one-time setup of this lane. Unrelated changes are separate goals.

Before the first edit, the objective names the exact commands: `npm run check`, `npm test`, and the Electron scripts that cover the changed behavior and can run on this OS. If no check exists, the objective names the regression file the goal will add. If those commands are missing, or more than one script could apply and none is named, stop before editing.

## Start

1. If the latest Checks run on `dev` is red and `origin/main` has no commits that are not already in `dev`, stop. Do not edit.
2. If `origin/main` is not an ancestor of `dev`, merge it with the message `Merge origin/main into dev`, push that commit alone, and wait until Checks is green on macOS and Windows. A conflict, or a run that is still red, stops the goal. Do not start the feature edits.
3. If `origin/main` is already an ancestor, do not merge.
4. Do not sync `main` except at the start of a goal. Do not rebase.

The merge step is done only when both OS jobs are green.

## Done

Local commands named for this goal pass on this OS. A platform script this OS cannot run does not block the goal.

The Checks workflow for this goal's push is green on macOS and Windows. A run that has only started is not done. Checks runs the full workflow, not a path filter.

A round may wait until the current run finishes. Pending is not a failure and does not spend a round. A new round starts only after a red result this goal will fix, or after a new push. The cap is 8 rounds, shared with the merge wait. When the cap is exhausted, or the failure is outside the goal, stop.

A red run inside the goal and inside the cap is fixed and pushed again.

## Stop

Stop the goal. Do not ask, and do not choose a missing product behavior.

- The commands are not named before the edit.
- The goal needs a choice the repo does not default. Examples, not decisions: closing during the Undo Send delay; the Undo Send length; the autosave pause; inbox changes past the first 50; an unconfirmed capability (explain the limit, or offer browser OWA); a version number that [docs/FEATURE-ROADMAP.md](FEATURE-ROADMAP.md) and [docs/OWA-TODO.md](OWA-TODO.md) assign to different behavior. If those files later state a default, follow the file.
- A human gate: Xerj, a real mailbox, signing, Keychain, sending mail, a calendar write, module install, or visual acceptance.
- The push is not a fast-forward.
- The merge conflicts, or Checks is still red after the merge.
- `dev` is red and `main` has nothing to merge.
- The round cap is exhausted.
- Switching to `dev` would take or drop unrelated tracked changes.
- Push or Checks cannot be read.

In this harness, create a goal with a cap of 8 rounds. Mark it complete only when both OS jobs are green. Mark it blocked on a stop.
