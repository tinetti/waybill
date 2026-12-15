---
description: "OpenSpec archive — fold completed deltas into the living spec (Sonnet, low effort)"
model: sonnet
effort: low
allowed-tools: Skill, Edit, Write, Bash(openspec:*), Bash(mkdir:*), Bash(mv:*), Bash(git add:*), Bash(git commit:*), Bash(git status:*)
---

<!--
This is the carrier for Waybill's archive leg, and it runs unattended: no step below may stop to
ask. `allowed-tools` therefore covers everything the archive does — the skill call, the spec sync's
edits to `openspec/specs/**`, the `mkdir` and `mv` that archive the change, and the commit. Without
the commit the leg is not done: the archive stamp already passes on an uncommitted move, and the
review leg would then start on a dirty tree.

Every question `opsx:archive` can raise is answered here in advance, and the answer to anything
that is not finished work is always to cancel and report. Archiving unsynced specs, or confirming
past an incomplete-work warning, is never the unattended answer.
-->

Invoke the `opsx:archive` skill and follow it exactly, with the answers below standing in for me.

If this project has no `openspec/` directory, stop and tell me to run `openspec init` first.

If `opsx:archive` cannot be resolved in this session, say so in one line and stop — do not substitute a similarly named skill. If `.opencode/skills/openspec-*` exists, add that OpenSpec was set up for OpenCode only; either way, tell me to run `openspec init --tools claude` in this project.

## The change

Pass the change id below to `opsx:archive` explicitly, as its change name. If it is empty, run
`openspec list --json`: with exactly one active change, use that one; with more than one, stop and
report the active changes by name — do not choose between them.

## The answers to its prompts

Answer each prompt the skill raises by name, without asking me:

- **Delta specs not yet synced** — answer **Sync now**, and let the sync run inline to completion
  before anything moves.
- **Delta specs already synced** — answer **Archive now**.
- **Sync blocked** (a capability the sync cannot apply, or a sync or verification that reports a
  stop) — answer **Cancel**. Report what blocked it, capability by capability, and stop. Never
  choose "Archive without syncing".
- **Incomplete artifacts or unticked tasks** — decline the confirmation: **cancel** and report which
  artifacts or how many tasks are incomplete, then stop. Never confirm past the warning.
- **The archive target already exists** — report the path and stop. Do not rename, delete or
  overwrite anything.
- **Any other question** — do not guess an answer. Cancel, report the question, and stop.

Every cancel above leaves the change where it was, archives nothing and commits nothing.

## Commit the archive

Once the change has moved under `openspec/changes/archive/`, stage the archive's own work — the
archived folder, the removal of the active folder, and any main spec the sync wrote:

```
git add -A -- openspec/changes openspec/specs
```

(Leave `openspec/specs` off the line if the sync wrote nothing and the directory does not exist.)
Then commit it in one commit whose one-line message names the change, for example
`chore: archive <change-id>`. If the commit fails — a hook, a missing identity, anything — report
git's error and stop; do not retry with hooks skipped.

Finish with `git status --porcelain`. Say that it is empty, or, if it is not, list what is left and
stop: the review leg will not open a request over a dirty tree.

Change to archive: $ARGUMENTS
