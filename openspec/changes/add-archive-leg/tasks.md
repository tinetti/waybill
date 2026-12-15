## 1. Failing tests first (route and inference)

- [x] 1.1 In `tests/legs.test.js:34-38`, pin the seven leg ids in order (`bay,ideate,specify,execute,archive,review,cleanup`) and retitle the test so it no longer says "six". In `:50`, add `archive` to the expected `BOOKABLE_IDS`. Verify: `node --test tests/legs.test.js` fails on the missing `archive` leg.
- [x] 1.2 Add `tests/fixtures/archive.js` exporting `archiveFixture(branch)`. Move today's `reviewFixture` body into it: change `add-thing`, every task ticked, at the **active** path `openspec/changes/add-thing/tasks.md`. Verify: the file exists and exports `archiveFixture`.
- [x] 1.3 Rewrite `tests/fixtures/review.js` so it writes the ticked `tasks.md` under `openspec/changes/archive/2026-01-01-add-thing/tasks.md`, with no active change. Update its doc comment to say the old body moved to `archive.js`. `cleanup.js` delegates to it, so leave it unchanged. Verify: `grep -n 'changes/archive/' tests/fixtures/review.js` finds the archived path.
- [x] 1.4 In `tests/inference.test.js`, update the existing expectations:
  - the cases table (`:140-147`) gains an `archive` row using `archiveFixture`;
  - the "all complete" case at `:285` (active change, every task ticked) now expects `archive`;
  - the completed list at `:575` gains `archive`;
  - the finished-but-unarchived case at `:580-584` now expects `archive`.

  Verify: these cases fail before 2.1 lands.
- [x] 1.5 Add `archive leg: a fully ticked active change resolves to archive` to `tests/inference.test.js`. It asserts leg `archive`, booking command `/spec:archive` and changeId `add-thing`. Verify: it fails before 2.1.
- [x] 1.6 Add `archive leg: an archived change of the docket's own resolves to review`. It uses an archived `tasks.md` committed on the branch, so it is in the diff, and no active change. Also assert that the same state, plus an open request (`forgePath('open')`), resolves to `cleanup`. Verify: it fails before 2.1–2.2.
- [x] 1.7 Add `archive leg: an overlay that rebooks execute away from OpenSpec without rebooking archive stalls at archive`. The overlay's `execute` stamp must pass with no `openspec/` directory at all. Assert that the docket resolves to `archive`. Verify: it fails before 2.1.
- [x] 1.8 Add an edge case titled with `archive leg`: a change archived on the trunk does not stamp the archive leg. Commit an archived change on the base branch, then give the branch an active change with every task ticked. The docket must resolve to `archive`. Verify: the case is present, and passes or fails for the stated reason.
- [x] 1.9 Add `archive leg: the superpowers-execute example walks through archive to review`. Load `examples/` as the overlay, following the pattern at `tests/commands.test.js:658-700` and `tests/bookings-overlay.test.js:395`. Assert ticked-active → `archive`, then the change archived on the branch → `review`, not `execute`. Verify: it fails before 3.1.

## 2. Route and booking

- [x] 2.1 In `src/legs.js`, insert `{ id: 'archive', owner: 'booking' }` into `LEGS` between `execute` and `review`, and update any doc comment that enumerates the legs. Verify: the route-order check from the contract exits 0, and `node --test tests/legs.test.js` passes:

  ```
  node --input-type=module -e "const {LEGS}=await import('./src/legs.js'); process.exit(LEGS.map(l=>l.id).join()==='bay,ideate,specify,execute,archive,review,cleanup'?0:1)"
  ```
- [x] 2.2 Create `bookings/openspec-archive.md`.
  - Frontmatter:
    - `leg: archive`
    - `command: /spec:archive`
    - `model: sonnet`
    - `effort: low`
    - `handover: through`
    - `stampPath: openspec/changes/archive/**/tasks.md`
    - no `argument`, so it defaults to `change-id`
    - no `brief`
  - Body, which says three things:
    - what the leg does: sync deltas into `openspec/specs/`, move the change under `openspec/changes/archive/`, commit;
    - why it sits before review: the PR ships the archive with the code;
    - that an overlay which rebooks execute away from OpenSpec must rebook this leg too.

  Verify: `node --test tests/bookings.test.js` loads it.
- [x] 2.3 In `tests/bookings.test.js:166`, add `archive` to the list of legs that take no brief. Verify: `node --test tests/bookings.test.js` passes.
- [x] 2.4 Verify: `node --test --test-reporter=tap --test-name-pattern='archive leg' tests/inference.test.js | grep -qE '^# pass ([4-9]|[1-9][0-9]+)$'` exits 0 for 1.5–1.8. Task 1.9 waits for 3.1.

## 3. Example overlay

- [x] 3.1 In `examples/superpowers-execute.md`, replace its `stampCmd` (the `ls openspec/changes/*/tasks.md && ! grep …` one) with `stampPath: openspec/changes/**/tasks.md`, as `bookings/openspec-execute.md` has. Update the body sentence that describes the stamp. Verify: the test from 1.9 passes, and so does `node --test tests/bookings-overlay.test.js tests/commands.test.js`.

## 4. `/spec:archive` unattended wrapper

- [ ] 4.1 In `commands/spec/archive.md`, widen the frontmatter to `allowed-tools: Skill, Edit, Write, Bash(openspec:*), Bash(mkdir:*), Bash(mv:*), Bash(git add:*), Bash(git commit:*), Bash(git status:*)`. Keep `model: sonnet` and `effort: low`. Verify: the contract's allowed-tools loop exits 0:

  ```
  f=$(grep -E '^allowed-tools:' commands/spec/archive.md); for t in 'Skill' 'Edit' 'Write' 'Bash(openspec' 'Bash(mkdir' 'Bash(mv' 'Bash(git add' 'Bash(git commit'; do printf '%s' "$f" | grep -qF "$t" || exit 1; done
  ```
- [ ] 4.2 Rewrite the body of `commands/spec/archive.md`.
  - Keep the guards for a missing `openspec/` and for `opsx:archive` that can't be resolved.
  - Pass `$ARGUMENTS` to `opsx:archive` as the change id. If it is empty and more than one change is active, stop and report.
  - Pre-answer the prompts:
    - unsynced deltas → **"Sync now"**;
    - already synced → **"Archive now"**;
    - sync blocked → **cancel**, report what blocked it, stop, and never archive unsynced;
    - incomplete artifacts or unticked tasks → **cancel** and report, and never confirm past the warning;
    - archive target already exists → report and stop.
  - Then `git add` the archived folder, the removed active folder and any synced `openspec/specs/**`, and `git commit` with a one-line message that names the change. A failed commit is reported and stops the run.
  - End by confirming `git status --porcelain` is empty.

  Verify: `grep -q 'Sync now' commands/spec/archive.md && grep -q 'Archive now' commands/spec/archive.md && grep -qi 'cancel' commands/spec/archive.md` exits 0.
- [ ] 4.3 Check the tests that pin command files against the new frontmatter and body: `tests/commands.test.js`, `tests/frontmatter.test.js` and `tests/bang-lines.test.js`. Update a pin only where it records the old `allowed-tools`. Verify: `node --test tests/commands.test.js tests/frontmatter.test.js tests/bang-lines.test.js` passes.
- [ ] 4.4 Read the finished `commands/spec/archive.md`. Confirm that the blocked-sync, incomplete-artifacts and failed-commit paths each end in a report and a stop, and that none archives or commits past them. Verify: these paths are a judgment check and are not exercised. Note the result in the commit body.

## 5. Help card

- [ ] 5.1 In `tests/help.test.js:148-160`, add `archive: 'change archived'` to the stamp-phrase map. Verify: it fails before 5.2.
- [ ] 5.2 In `src/help.js:21`, add `archive: 'change archived'` to `STAMP_LABELS`, and update the doc comment above it to say why archive has a label: its path basename would read `tasks.md`, the same as specify. Verify: `node --test tests/help.test.js` passes, and the page stays ≤ `MAX_LINES` (45).

## 6. Remaining test tables

- [ ] 6.1 In `tests/waybill.test.js`, make these changes:
  - add `archive` to the `HAS_BAY` set (`:121`);
  - add an archive row using the `archive` golden to the cases table (`:126-133`);
  - update the "complete" case (`:165`);
  - set the cleanup `index` at `:271-272` to 7, or derive it from `LEGS`.

  Verify: these cases fail only on missing or stale goldens. Section 7 fixes those.
- [ ] 6.2 In `tests/booking-swap.test.js`, `:60-64` uses an "every task ticked" fixture to mean finished. Make it an archived change, or expect `archive`, whichever the test means. Recheck the cleanup assumption at `:99`. Verify: `node --test tests/booking-swap.test.js` passes.
- [ ] 6.3 In `tests/cli.test.js:1260`, recheck that `cleanupFixture` still reaches cleanup now that `review.js` writes an archived change. Fix the fixture or the expectation if not. Verify: `node --test tests/cli.test.js` passes.

## 7. Goldens

- [ ] 7.1 Run `UPDATE_GOLDEN=1 node --test tests/`, which writes the new `tests/golden/archive.txt` and `tests/golden/archive.md` and regenerates the rest. Verify: `grep -q 'leg 5 of 7 (archive)' tests/golden/archive.txt && grep -qx '/model sonnet' tests/golden/archive.txt && grep -qx '/effort low' tests/golden/archive.txt && grep -qx '/spec:archive add-thing' tests/golden/archive.txt` exits 0.
- [ ] 7.2 Read the `git diff` of every regenerated golden. These are bay, bay-cut, the ideate goldens, the specify goldens, execute, review, cleanup, complete, findings, next-run, next-branch-only, next-stale-leg, status, select, fleet, trunk-one-docket, the fleet-dash goldens and help.txt. Confirm that only the leg count ("of 7", `/7`), the tick strip and the route row moved. Verify: there are no other hunks. Revert and investigate any golden with an unrelated hunk.

## 8. Prose

- [ ] 8.1 Update `README.md`:
  - `:3` "six legs" → seven;
  - `:12` and `:165-166` "leg N of 6" → "of 7";
  - the route table at `:45-52` gains an archive row;
  - `:60` "Legs 1 and 6 are wrapper-owned" → 1 and 7;
  - `:64` "Row 5" → row 6;
  - `:69` "rows 2 to 4": check it;
  - the bare-command note at `:102-104` also covers `/spec:archive`;
  - `:154` "removed at leg 6" → 7;
  - prerequisites table at `:310-314`: check it;
  - `:349` "Leg 6 is the one most likely…" → 7.

  Also mention the archive leg in the swapping/overlay section. Verify: `grep -niwE 'six legs|all six|there are six|of 6' README.md` finds nothing.
- [ ] 8.2 In `docs/guide/01-ride-along.md`:
  - make these changes:
    - `:6` "crossed six legs" → seven;
    - every "leg N of 6" sample → "of 7";
    - the tick strips at `:250` and `:317`;
    - `:358` "Six legs, every one stamped".
  - add `## Leg 5 · archive`, whose waybill fence is byte-identical to `tests/golden/archive.txt`.
  - renumber `## Leg 5 · review` → 6 and `## Leg 6 · cleanup` → 7.

  Verify: `node --test tests/guide.test.js` passes.
- [ ] 8.3 In `docs/guide/02-glossary.md`, change `:32-33` "There are six: …" to seven, with archive in the list, and fix `:40` "all six legs". In `docs/guide/README.md`, fix `:13` "through all six legs". Verify: `grep -rniwE 'six legs|all six|there are six|of 6' docs/guide` finds nothing.
- [ ] 8.4 In `docs/guide/03-reference.md`, make these changes:
  - check the `:26` "legs 3 and 4";
  - add `archive` to the enumeration of the `leg` key at `:130`;
  - in the leg-number table at `:222-224`, add 5 archive, review 6 and cleanup 7;
  - document that `/waybill:spec:archive` runs unattended (`:24`).

  Verify: `node --test tests/guide.test.js` passes.
- [ ] 8.5 In the `bookings/waybill-review.md` body (`:10-11`), change "Every box in the tasks list is ticked, so the work is done" to also say the change is archived. Verify: `node --test tests/bookings.test.js` passes.
- [ ] 8.6 In `src/fleet.js`, change `:28` and `:36` "leg 6 is stamped only once the bay is gone" → leg 7. In `src/doctor.js`, change the `:173` comment "Legs 5 and 6" → legs 3 and 4, to match the detail string at `:187`. Verify: `grep -rniE '\blegs? [0-9]' src` hits name the right legs.
- [ ] 8.7 Add an `## Unreleased` entry to `CHANGELOG.md`, following the convention at `:32-34`. It is a `###` headline paragraph marked **BREAKING**, and it says three things:
  - the route is now seven legs, with `archive` between execute and review;
  - an overlay that rebooks execute away from OpenSpec must also rebook `archive`;
  - any execute stamp that reads active change directories must also accept an archived change, as `examples/superpowers-execute.md` now does.

  Name no version. Verify: `grep -n '## Unreleased' CHANGELOG.md` finds the entry, and it contains `BREAKING`.

## 9. Verification

- [ ] 9.1 Verify: `! grep -rniwE 'six legs|all six|there are six|of 6' README.md docs/guide src commands bookings` exits 0.
- [ ] 9.2 Read every hit of `grep -rniE '\blegs? [0-9]' README.md src docs/guide` and confirm each names the right leg under the seven-leg route. Verify: this is a judgment check. Note the result in the commit body.
- [ ] 9.3 Verify: `node --test tests/` exits 0. This is the full suite, the only gate, because the repo has no lint, typecheck or CI. Then `openspec validate add-archive-leg --strict` reports the change valid.
- [ ] 9.4 Confirm that the dogfood steps in design.md (decision 8) still match the wrapper's final name and argument. If they don't, update them. The archive leg runs this check, and the review leg copies the result into the PR description. Tick this box during execute, once the steps are confirmed. The dogfood run itself is not a task, because execute cannot finish while a task waits on archive. Verify: the decision 8 steps name `/waybill:spec:archive add-archive-leg` and `node bin/waybill next --json`.
