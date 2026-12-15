# Archive leg Contract

**Created**: 2026-12-14
**Readiness**: All 5 gates ready
**Status**: Approved
**Approval**: Interactive review
**Supersedes**: None

## Problem Statement

Waybill's route runs bay → ideate → specify → execute → review → cleanup. The specify leg opens an OpenSpec change and the execute leg ticks its tasks, but no leg archives it: commands/spec/archive.md exists, yet no booking in bookings/ names it. Every docket therefore merges with its change still active under openspec/changes/.

The residue grows by one per merge. Today main carries three shipped-but-active changes (add-fleet-verb, add-next-leg-brief, help-plugin-form), and anything scanning for work in flight — the operator, /ideation:autopilot — reads shipped work as unfinished. The operator hit this directly: /waybill:bay --list found no work while autopilot reported several unfinished streams, all of them already on main.

OpenSpec's own archive step (opsx:archive) is not a drop-in leg: it asks whether to sync delta specs, needs mkdir/mv beyond commands/spec/archive.md's allowed-tools, and does not commit — while the review leg refuses to start on a dirty tree.

## Goals

1. A docket whose branch-owned OpenSpec change has every task ticked but is not archived resolves to leg `archive` (leg 5 of 7), and its waybill renders `/spec:archive <change-id>` on sonnet at low effort.
2. A docket whose branch diff contains `openspec/changes/archive/*/tasks.md` (and no active change of its own) resolves to leg `review`.
3. `/waybill:spec:archive` syncs delta specs, archives the change and commits the move with no interactive prompt, so review starts on a clean tree; a blocked sync cancels and reports instead of archiving unsynced.
4. No prose surface (README, docs/guide, src, commands, bookings) still describes a six-leg route.

## Success Criteria

- [ ] The route lists the archive leg between execute and review — check: `node --input-type=module -e "const {LEGS}=await import('./src/legs.js'); process.exit(LEGS.map(l=>l.id).join()==='bay,ideate,specify,execute,archive,review,cleanup'?0:1)"` → exits 0
- [ ] Inference has at least four new cases whose titles contain 'archive leg', all passing: a ticked-but-active change lands on archive; an archived change lands on review; a non-OpenSpec overlay without an archive booking stalls at archive (pinning the BREAKING change); the shipped examples/superpowers-execute.md overlay walks through archive to review — check: `node --test --test-reporter=tap --test-name-pattern='archive leg' tests/inference.test.js | grep -qE '^# pass ([4-9]|[1-9][0-9]+)$'` → exits 0
- [ ] The archive waybill is leg 5 of 7 and renders /model sonnet, /effort low and /spec:archive with the docket's change id — check: `grep -q 'leg 5 of 7 (archive)' tests/golden/archive.txt && grep -qx '/model sonnet' tests/golden/archive.txt && grep -qx '/effort low' tests/golden/archive.txt && grep -qx '/spec:archive add-thing' tests/golden/archive.txt` → exits 0
- [ ] /spec:archive's frontmatter allows every tool the unattended run needs: the skill call, the spec-sync edits, the move and the commit — check: `f=$(grep -E '^allowed-tools:' commands/spec/archive.md); for t in 'Skill' 'Edit' 'Write' 'Bash(openspec' 'Bash(mkdir' 'Bash(mv' 'Bash(git add' 'Bash(git commit'; do printf '%s' "$f" | grep -qF "$t" || exit 1; done` → exits 0
- [ ] /spec:archive's body pre-answers each opsx:archive prompt: Sync now when deltas are unsynced, Archive now when already synced, and cancel-and-report on a blocked sync or incomplete artifacts — check: `grep -q 'Sync now' commands/spec/archive.md && grep -q 'Archive now' commands/spec/archive.md && grep -qi 'cancel' commands/spec/archive.md` → exits 0
- [ ] No prose describes a six-leg route — check: `! grep -rniwE 'six legs|all six|there are six|of 6' README.md docs/guide src commands bookings` → exits 0 (no matches)
- [ ] Every numbered leg reference names the right leg under the seven-leg route (cleanup is now leg 7, review leg 6) — judgment call: The reviewer reads every hit of `grep -rniE '\blegs? [0-9]' README.md src docs/guide` (e.g. README.md:60, :154, :349; src/fleet.js:28, :36) and confirms each names the right leg.
- [ ] The full suite passes, including regenerated goldens and the guide's per-leg headings and waybill fences — check: `node --test tests/` → exits 0
- [ ] This docket's own archive leg runs /spec:archive end to end with no prompt, and waybill then reports review — judgment call: The operator runs this docket's archive leg (after execute) from a session that loads the worktree's commands (`claude --plugin-dir <worktree>`, invoking /waybill:spec:archive), since the installed plugin and ~/.claude/commands/spec/archive.md still carry the old text: it finishes without asking anything, the tree is clean, and the worktree's `node bin/waybill next --json` reports leg review. The blocked-sync and incomplete-artifacts cancel paths are reviewed by reading archive.md, not exercised.

## Scope Boundaries

### In Scope

- Add { id: 'archive', owner: 'booking' } to LEGS in src/legs.js, between execute and review — The route is the LEGS array; inference walks it and needs no other change.
- New booking bookings/openspec-archive.md: leg archive, command /spec:archive, model sonnet, effort low, handover through, default change-id argument, no brief, stampPath openspec/changes/archive/**/tasks.md — The stamp is branch-scoped by the diff, so it proves this docket archived its own change.
- commands/spec/archive.md: allowed-tools adds Skill, Edit, Write (spec sync edits openspec/specs/** in place), Bash(mkdir:*), Bash(mv:*), Bash(git add:*), Bash(git commit:*) beside Bash(openspec:*); body passes the change id explicitly and pre-answers every opsx:archive prompt — 'Sync now' when deltas are unsynced, 'Archive now' when already synced, cancel and report on a blocked sync or incomplete artifacts — then stages and commits the archive move, treating a failed commit as a reported stop — opsx:archive is interactive and does not commit; the review leg stops on a dirty tree, and the archive stampPath already passes on an uncommitted mv, so the commit is load-bearing.
- Tests: new tests/fixtures/archive.js (today's ticked-active state), tests/fixtures/review.js rewritten to an archived change, new inference cases (archive, review, overlay stall), legs/waybill/help/booking-swap tables updated, goldens regenerated plus archive.txt/archive.md — Fixtures that model 'work finished' as an active ticked change now land on archive, not review.
- src/help.js STAMP_LABELS entry for the archive stamp (e.g. 'change archived') — Without it the help card prints the basename tasks.md, indistinguishable from the specify row.
- Prose: README route table and leg numbering, docs/guide 01–03 and README (new 'Leg 5 · archive' ride-along section, renumbered review/cleanup), bookings/waybill-review.md body — Waybill describes its route in prose outside src/, and tests/guide.test.js requires a heading and golden-matching fence per leg.
- Fix src/doctor.js:173 ('Legs 5 and 6' should read legs 3 and 4, as its detail string at :187 already does) — Already wrong today; trivial adjacent fix.
- CHANGELOG ## Unreleased entry marked BREAKING: an overlay that rebooks execute away from OpenSpec must also rebook archive, and any execute stamp that reads active change directories must also accept an archived change — Repo convention marks route shifts BREAKING; such overlays would otherwise stall at archive or fall back to execute.
- Fix examples/superpowers-execute.md's stampCmd so it also passes for an archived change (openspec/changes/archive/*/tasks.md), with an inference case walking that overlay through archive to review — Its stamp ls/greps active openspec/changes/*/tasks.md, so once the archive leg moves the change the execute stamp un-stamps and the docket falls back to execute.

### Out of Scope

- Archiving the three leftover changes (add-fleet-verb, add-next-leg-brief, help-plugin-form) — Separate chore PR; needs the operator's call on add-next-leg-brief task 9.3.
- Waybill awareness of ideation streams — The first fix is upstream in ideation (a squash-proof completion check); waybill should not parse another plugin's files.
- Changing /ideation:autopilot's behaviour — Another plugin; its false positives come from squash merges, not from waybill.
- Editing OpenSpec's opsx:archive skill — Upstream-owned; waybill's /spec:archive wrapper pre-answers its prompts instead.
- Auto-skipping the archive leg for non-OpenSpec dockets — Rejected in favour of an archive-proving stamp plus overlays rebooking archive.
- Dockets with more than one OpenSpec change — Waybill already models one change per docket (discoverChangeId picks one).
- A 'shipped but unarchived' report in status/fleet — Reports the residue without preventing it; nothing left to report once the leg exists.
- An example archive booking for non-OpenSpec overlays — No such overlay ships today; its stamp would need the rejected 'no active change' design. Write it when the first such overlay exists — the CHANGELOG note and overlay-stall test cover the meantime.

### Future Considerations

- Once ideation has a squash-proof completion check, waybill could call ideation's scripts/verify.mjs to report ideation streams, rather than parse its files.

## Decisions Considered and Rejected

- **Archive in the same PR as the code, as a leg between execute and review** — rejected: Archive after merge as a follow-up on main (a leg after review). The archive describes the code it ships with; a post-merge leg leaves main carrying an active change between merge and follow-up.
- **Make archive its own route leg** — rejected: Append a 'then archive' step to the execute booking's body. A body step has no stamp of its own, so inference could not tell an archived docket from an unarchived one.
- **Prevent the residue with a route leg** — rejected: A 'shipped but unarchived' line in status/fleet on the trunk. It reports the residue without preventing it, and once the leg exists it has nothing to report.
- **Change the route** — rejected: Archive by hand with no route change. Fixes today only; the pile regrows on the next merge.
- **Keep waybill ignorant of ideation's internals** — rejected: Teach waybill to read ideation contracts / autopilot run records. Couples waybill to another plugin's format, and that signal is exactly what produced four false positives.
- **The leg always syncs delta specs, archives, then commits the move, unattended** — rejected: Ask the operator about sync each time; or archive without syncing. Asking needs a human at a cheap mechanical leg; not syncing lets living specs drift from what shipped.
- **Stamp on openspec/changes/archive/**/tasks.md; overlays that rebook execute must also rebook archive (CHANGELOG BREAKING plus an example booking)** — rejected: A stampCmd passing when the branch has no active change; or passing on path OR no-change. The first proves the absence of a change rather than an archive; the second needs new OR semantics in the booking loader, where path and cmd must both pass today.
- **Booking is sonnet / low / handover through** — rejected: sonnet / low / transfer; or haiku / low / transfer. Matches commands/spec/archive.md's frontmatter and review's handover; haiku is too weak for the spec-sync editing.
- **On a blocked sync, cancel and report; the docket stays on archive** — rejected: Archive without syncing to keep the leg unattended. Never ship unsynced specs silently; a conflict is rare and needs a human anyway.
- **One tier, one spec, one PR** — rejected: Split code and prose into separate PRs. tests/guide.test.js and the goldens couple route code to the guide prose, so a split cannot stay green.
- **Fix the shipped examples/superpowers-execute.md stamp to accept an archived change (critic: hidden-dependency)** — rejected: Ship a new example archive booking for non-OpenSpec overlays (pre-critic plan). The shipped example is OpenSpec-based and would un-stamp execute once its change is archived; no non-OpenSpec overlay exists to need an example, and its stamp would need the rejected no-change design.
- **/spec:archive allows Skill, Edit and Write alongside the mkdir/mv/git tools, and pre-answers every opsx:archive prompt (critic: hidden-dependency)** — rejected: Allow only mkdir, mv, git add, git commit and pre-answer only the sync prompt (pre-critic plan). The sync step edits openspec/specs/** in place via a skill, and opsx:archive also prompts when already synced or artifacts are incomplete — any of these would break the unattended run.

## Execution Plan

_Added during Phase 5 handoff. Pick up this contract cold and know exactly how to execute._

### Dependency Graph

```
Archive leg
```

### Execution Steps

**Run the project** (recommended) — autopilot reads this contract, plans dependency waves, runs independent phases in parallel, and gates on failure:

```bash
/ideation:autopilot docs/ideation/archive-leg/contract.md
```

**Or run it unattended** — a `/goal` is a durability wrapper around the same autopilot run: Claude re-checks the condition before it is allowed to stop, so failures get repaired and re-run. Generated by `contract-gen --print-goal`; this is the only copy of that string:

```
/goal Drive the Archive leg contract (archive-leg) to completion with /ideation:autopilot.

1. Run `/ideation:autopilot docs/ideation/archive-leg/contract.md`.
2. It dispatches a BACKGROUND workflow. Wait for the completion notification — never start a second autopilot run while one is in flight.
3. Then run the ideation plugin's `scripts/verify.mjs` against `docs/ideation/archive-leg/contract-data.json` and leave its VERIFY line in the conversation. Resolve the plugin's install directory first — `${CLAUDE_PLUGIN_ROOT}/scripts/verify.mjs` is a placeholder, not a shell variable, and bash will not expand it. That line is the only evidence this goal is judged on.
4. If anything failed, fix the spec or the implementation and go back to step 1. Autopilot skips phases that already have commits.

Done when the most recent VERIFY line reads fail=0 and commits=1/1 — or when two consecutive VERIFY lines are identical and still failing, in which case name the failing checks and stop, because a contract whose checks have rotted must not trap the run.
```

**Or run phases manually** in dependency order:

**Strategy**: Sequential

1. **Phase 1** — Archive leg _(blocking)_

   ```bash
   /ideation:execute-spec docs/ideation/archive-leg/spec.md
   ```

---

_This contract was generated from brain dump input. Review and approve before proceeding to specification._
