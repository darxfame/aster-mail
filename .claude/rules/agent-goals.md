# Agent goals lane

`docs/agent-goals.md` is the source of truth for an agent goal. Read it before
starting, continuing or stopping a goal.

- Work only on `dev`. If the session is on another branch and you start a goal,
  switch to `dev`; create it once from `origin/main` if it does not exist, and
  use `origin/dev` if it already exists. Do not commit on another branch.
- Commit only files this goal changed. Never stage unrelated dirty or untracked
  files. Push `origin/dev` and set upstream on the first push. Git actions on
  `dev` are unrestricted; on `main`/`master` ask the user before commit, push
  and pull request actions.
- Do not tag, release or merge into `main`. Do not open a pull request to start
  Checks. Do not add branch protection.
- One named objective per goal: one observable behavior change, or the one-time
  setup of this lane. Unrelated changes are separate goals.
- Before the first edit, name the exact verification commands for the objective:
  `npm run check`, `npm test`, and the Electron scripts that cover the changed
  behavior and can run on this OS. If no check exists, name the regression file
  the goal will add. If the commands are missing or ambiguous, stop before
  editing.
- Start: if the latest Checks run on `dev` is red and `origin/main` has no
  commits missing from `dev`, stop. If `origin/main` is not an ancestor of `dev`,
  merge it as `Merge origin/main into dev`, push that commit alone, and wait
  until Checks is green on macOS and Windows. Do not rebase.
- Done only when local named commands pass on this OS and the Checks workflow
  for this goal's push is green on macOS and Windows. A run that has only started
  is not done. The cap is 8 rounds shared with the merge wait.
- Stop and do not ask when: commands were not named, the goal needs a product
  decision the repository does not default, a human gate is needed (Xerj, a real
  mailbox, signing, Keychain, sending mail, a calendar write, module install, or
  visual acceptance), the push is not a fast-forward, the merge conflicts or
  Checks stays red after the merge, switching to `dev` would drop unrelated
  changes, or push/Checks cannot be read.
