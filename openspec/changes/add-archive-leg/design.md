## Context

The route is the ordered `LEGS` array in `src/legs.js`. Inference walks it and stops at the first
leg whose stamp fails (`src/inference.js:38-40`). A booking-owned leg is judged entirely by its
booking's stamp. A `stampPath` glob counts only files in the branch's diff against the default branch
(`src/bookings.js:256-301`). `execute` is a `progress` leg: its stamp is additionally held to the
docket's own task count (`src/inference.js:60-67`). `discoverChangeId` ignores `openspec/changes/archive/`
(`src/progress.js:88,103`).

The ideation contract and spec in `docs/ideation/archive-leg/` give the full file:line inventory. This
document records only the decisions that shape the implementation.

## Goals / Non-Goals

**Goals:**
- Adding the leg needs no change to inference or to the booking loader. It needs one array entry and
  one booking file.
- `/spec:archive` runs with no prompt and leaves a clean tree, so review's clean-tree guard
  (`commands/review.md:44-47`) never trips on the archive's own work.
- Each test fixture asserts the leg it claims to model. No fixture lands on `archive` while it
  claims to be `review`.

**Non-Goals:**
- No OR semantics in the booking loader. `stampPath` and `stampCmd` still must both pass.
- No auto-skip of the leg for dockets that don't use OpenSpec.
- No change to `opsx:archive` itself.

## Decisions

**1. Stamp on `openspec/changes/archive/**/tasks.md`, diff-scoped.**
Because the path is diff-scoped, the stamp proves that *this* branch archived a change. A change
inherited from the trunk never counts.
- Rejected: a `stampCmd` that passes when no active change remains. That proves the change is absent,
  not that it was archived, and it would pass on a docket that never had a change.
- Rejected: "path OR no change". That needs OR semantics the loader does not have.

**2. Ordering falls out of the existing model.**
With an active change that is fully ticked:
- `execute`'s path stamp and progress check both pass;
- `archive`'s stamp fails, so the docket is on `archive`, and the default `change-id` argument
  renders `/spec:archive <id>`.

After the `mv`:
- the change id is null;
- `execute`'s `**` glob still matches inside `archive/`, so execute stays stamped;
- `archive`'s stamp passes, so the docket is on `review`.

`tests/inference.test.js:570-578` already pins this second half. Nothing in `src/inference.js` changes.

**3. The wrapper pre-answers by prompt name and commits.**
`opsx:archive` is interactive and does not commit, so the wrapper body names each prompt's answer:
- `Sync now` for unsynced deltas;
- `Archive now` when the deltas are already synced;
- cancel and report for a blocked sync, incomplete artifacts or unticked tasks.

After the move, the wrapper runs `git add` and `git commit`. It allows `Skill`, `Edit` and `Write`,
because the sync edits `openspec/specs/**` in place through a skill; mkdir, mv and git alone would
still prompt. The commit is load-bearing: the stamp already passes on an uncommitted `mv`, so
without the commit waybill would report `review` on a dirty tree.

**4. Fix the shipped `superpowers-execute` example, without a new example archive booking.**
The example is OpenSpec-based. Its `stampCmd` reads only active `openspec/changes/*/tasks.md`, so it
would un-stamp execute after the archive. Switching it to `stampPath: openspec/changes/**/tasks.md`
fixes this. Branch-scoped tick counting stays, because the progress check belongs to the leg, not to
the booking. No overlay that avoids OpenSpec ships today, so an example archive booking would have
nothing to demonstrate.

**5. A display label, not the basename.**
Rule 3 of the help card would print `tasks.md` for the archive row, the same as specify's row.
`STAMP_LABELS.archive = 'change archived'` takes precedence, as `review`'s label already does.

**6. Split the "finished" fixture.**
Today `reviewFixture` writes an active change with every task ticked. That state now means
`archive`. Its body moves to a new `tests/fixtures/archive.js`, and `review.js` writes the ticked
`tasks.md` under `openspec/changes/archive/2026-01-01-add-thing/`. `cleanup.js` delegates to
`review.js` and follows it. `inference.test.js:88` counts one fixture per leg, so the new file is
required anyway.

**7. Goldens are regenerated, then read.**
`UPDATE_GOLDEN=1 node --test tests/` rewrites about 20 goldens. Each diff may move only the leg
count, the tick strip and the route row. Any other change is a regression.

**8. The dogfood run is not a checkbox in `tasks.md`.**
`execute` is a progress leg: one unticked box keeps the docket on execute. The wrapper also cancels
on unticked tasks. A "run this docket's own archive leg" box therefore could never be ticked before
the archive leg runs. The dogfood check happens during the archive leg itself. The tasks list carries
only work that can finish before archiving. These are the steps, for the archive leg's session:
1. Load the worktree's commands: `claude --plugin-dir <worktree>`.
2. Run `/waybill:spec:archive add-archive-leg`.
3. Check that it finished with no prompt.
4. Check that `git status --porcelain` is empty.
5. Check that `node bin/waybill next --json` (run in the worktree) reports `"leg": "review"`.

The review leg records the outcome in the PR description.

## Risks / Trade-offs

- **Risk:** existing overlays that rebook execute away from OpenSpec stall at `archive` after upgrade.
  → **Mitigation:** a BREAKING entry in the CHANGELOG, and an inference test that pins the stall so
  it stays a deliberate behaviour.
- **Risk:** a commit hook or a missing git identity makes the wrapper's commit fail, leaving a moved
  but uncommitted change. → **Mitigation:** the wrapper reports and stops, and review's clean-tree
  guard backs it up.
- **Risk:** blind golden regeneration pins wrong output. → **Mitigation:** decision 7, and a task
  that requires reading every diff.
- **Risk:** the installed plugin and `~/.claude/commands/spec/archive.md` still carry the old wrapper
  text, so the dogfood run must load the worktree's commands (`claude --plugin-dir <worktree>`,
  `/waybill:spec:archive`). → **Mitigation:** a manual step in the PR description.
- **Trade-off:** dockets that never touch OpenSpec now carry a leg they must rebook. This was accepted
  over an auto-skip, which would need the stamp the design rejects in decision 1.

## Migration Plan

The change ships in the next release PR as BREAKING; no version is named here. Dockets already past
execute land on `archive` after the upgrade and archive normally. Rollback is a revert of the PR,
after which dockets on `archive` fall back to `review`. The three leftover active changes on `main`
are archived in a separate chore PR. Until then, `discoverChangeId` keeps ignoring inherited changes.
