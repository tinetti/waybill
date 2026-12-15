# Implementation Spec: Archive leg

**Contract**: ./contract.md
**Estimated Effort**: M

## Technical Approach

Waybill's route is the ordered `LEGS` array in `src/legs.js`; inference walks it and stops at the first
leg whose stamp fails, so a new booking-owned leg needs one array entry and one booking file — no
inference change (`src/inference.js:38-40`, `src/legs.js:16-23`). Insert `{ id: 'archive', owner:
'booking' }` between `execute` and `review`, and ship `bookings/openspec-archive.md` carrying
`/spec:archive`, stamped on `openspec/changes/archive/**/tasks.md`. `stampPath` globs only count files
in the branch's own diff (`src/bookings.js:256-301`), so the stamp proves *this* docket archived its
change; changes archived on the trunk never count.

The ordering already works out: execute is a `progress` leg, so it stays open until the branch's
active change is fully ticked (`src/inference.js:60-67`). With every box ticked and the change still
active, execute is done and the archive stamp fails → the docket sits on `archive`, and the default
`change-id` argument renders `/spec:archive <id>`. After the archive `mv`, `discoverChangeId` skips
`archive/` (`src/progress.js:88,103`), the change id is null, execute's stamp still passes (its `**`
glob descends into `archive/`), the archive stamp passes → `review`. `tests/inference.test.js:570-578`
already pins that second half.

The real work is the unattended wrapper and the knock-on. `commands/spec/archive.md` wraps OpenSpec's
interactive `opsx:archive` skill; it must pre-answer every prompt, carry the tools the sync and move
need, and commit. Then every fixture that models "work finished" as an active ticked change now lands
on `archive`, so the fixtures, ~20 goldens, test tables and the prose that numbers the legs all move
by one. No release version is named here — the next release PR ships it.

## Decisions Considered and Rejected

_Carried from the contract; consult before making gap decisions._

- **Archive in the same PR as the code, as a leg between execute and review** — rejected: a leg after review (archive as a follow-up on main). The archive describes the code it ships with; a post-merge leg leaves main carrying an active change in between.
- **Make archive its own route leg** — rejected: a "then archive" step in the execute booking's body. A body step has no stamp, so inference could not tell archived from unarchived.
- **Prevent the residue with a route leg** — rejected: a "shipped but unarchived" line in status/fleet. It reports without preventing, and has nothing to report once the leg exists.
- **Change the route** — rejected: archive by hand. The pile regrows on the next merge.
- **Keep waybill ignorant of ideation's internals** — rejected: reading ideation contracts / autopilot run records. Couples to another plugin's format, whose signal produced four false positives.
- **Always sync delta specs, archive, then commit, unattended** — rejected: ask about sync each time; archive without syncing. Asking needs a human at a cheap leg; not syncing lets living specs drift.
- **Stamp on `openspec/changes/archive/**/tasks.md`; overlays that rebook execute must rebook archive (CHANGELOG BREAKING)** — rejected: a stampCmd passing when the branch has no active change; path-OR-no-change. The first proves absence, not an archive; the second needs OR semantics the loader lacks (path and cmd must both pass).
- **Booking sonnet / low / handover through** — rejected: sonnet/low/transfer; haiku/low/transfer. Matches `commands/spec/archive.md` and review's handover; haiku is too weak for spec-sync edits.
- **Blocked sync → cancel and report; docket stays on archive** — rejected: archive without syncing. Never ship unsynced specs silently.
- **One tier, one spec, one PR** — rejected: split code and prose PRs. `tests/guide.test.js` and the goldens couple them.
- **Fix `examples/superpowers-execute.md`'s stamp to tolerate an archived change** — rejected: ship a new example archive booking for non-OpenSpec overlays. The shipped example is OpenSpec-based and would un-stamp; no non-OpenSpec overlay exists.
- **`/spec:archive` allows `Skill`, `Edit`, `Write` beside the mkdir/mv/git tools and pre-answers every `opsx:archive` prompt** — rejected: only mkdir/mv/git and only the sync prompt. The sync edits `openspec/specs/**` via a skill, and the skill also prompts when already synced or artifacts are incomplete.

## Feedback Strategy

**Inner-loop command**: `node --test tests/inference.test.js` (~23s)

**Playground**: the `node --test` suite with the per-leg fixtures in `tests/fixtures/`, plus `node bin/waybill next --json` in a fixture repo for a one-off look.

**Why this approach**: the behaviour is "which leg does this repo state resolve to and what does its waybill say" — fixture repos plus golden files are exactly that, and inference tests are the fastest slice.

## File Changes

### New Files

| File Path | Purpose |
| --- | --- |
| `bookings/openspec-archive.md` | The archive leg's booking (frontmatter below) and a short body explaining the leg. |
| `tests/fixtures/archive.js` | `archiveFixture(branch)`: today's `reviewFixture` body — the change `add-thing` fully ticked at the **active** path. Required: `inference.test.js:88` expects one fixture per leg (`LEGS.length + 2`). |
| `tests/golden/archive.txt`, `tests/golden/archive.md` | Waybill goldens for the archive leg (write with `UPDATE_GOLDEN=1`, then inspect). |

### Modified Files

| File Path | Changes |
| --- | --- |
| `src/legs.js` | Insert `{ id: 'archive', owner: 'booking' }` between `execute` and `review`; update any doc comment that enumerates legs. |
| `commands/spec/archive.md` | Widen `allowed-tools`; body pre-answers every `opsx:archive` prompt, stages and commits the move (details below). |
| `src/help.js` | `STAMP_LABELS`: add `archive: 'change archived'` (else `stampOf` prints the basename `tasks.md`, same as specify); update the doc comment above it. |
| `src/doctor.js` | `:173` comment says "Legs 5 and 6" — should be legs 3 and 4, as the detail string at `:187` already says. |
| `src/fleet.js` | `:28`, `:36` "leg 6 is stamped only once the bay is gone" → leg 7 (cleanup). |
| `examples/superpowers-execute.md` | Replace its `stampCmd` (`ls openspec/changes/*/tasks.md && ! grep …`) with `stampPath: openspec/changes/**/tasks.md`, matching `bookings/openspec-execute.md`. The progress check is leg-level (`inference.js:60-67`), so tick-counting still applies, branch-scoped, and an archived change still stamps. Update its body sentence about the stamp. |
| `bookings/waybill-review.md` | Body `:10-11` "Every box in the tasks list is ticked, so the work is done" → also say the change is archived. |
| `tests/fixtures/review.js` | Write the ticked `tasks.md` under `openspec/changes/archive/2026-01-01-add-thing/tasks.md` (archived) instead of the active path; update the doc comment (the old body moved to `archive.js`). `cleanup.js` delegates to it and follows. |
| `tests/legs.test.js` | `:34-38` pin the seven ids in order (retitle away from "six"); `:50` `BOOKABLE_IDS` gains `archive`. |
| `tests/inference.test.js` | Cases table `:140-147` gains an archive row; `:285` ("all complete", active ticked) now expects `archive`; `:575` completed list gains `archive`; `:580-584` finished-but-unarchived now expects `archive`. Add the four **new** cases below, each title containing `archive leg`. |
| `tests/waybill.test.js` | `HAS_BAY` set `:121`, cases table `:126-133` (adds archive golden), `:165` "complete" case, `:271-272` cleanup `index: 6` → 7 (or derive from `LEGS`). |
| `tests/booking-swap.test.js` | `:60-64` "every task ticked" fixture now reaches `archive`, not `review` — use an archived change where it means "finished"; `:99` cleanup assumption. |
| `tests/cli.test.js` | `:1260` assumes `cleanupFixture` reaches cleanup — re-check after `review.js` changes. |
| `tests/help.test.js` | `:148-160` stamp-phrase map gains `archive: 'change archived'`. Help page must stay ≤ `MAX_LINES` (45; it is 40 today). |
| `tests/bookings.test.js` | `:166` list of legs that take no brief: add `archive`. |
| `tests/golden/*` | Regenerate every golden that embeds "of 6", `/6` or a tick strip: bay, bay-cut, ideate*, specify*, execute, review, cleanup, complete, findings, next-run, next-branch-only, next-stale-leg, status, select, fleet, trunk-one-docket, the three fleet-dash goldens, help.txt. Diff each — only the leg count/strip/row should move. |
| `README.md` | `:3` "six legs"; `:12`, `:165-166` "leg N of 6"; route table `:45-52` gains an archive row; `:60` "Legs 1 and 6 are wrapper-owned" → 1 and 7; `:64` "Row 5 is the one stock leg…" → row 6; `:69` "rows 2 to 4"; `:102-104` bare-command note now also covers `/spec:archive`; `:154` "removed at leg 6" → 7; prereqs table `:310-314`; `:349` "Leg 6 is the one most likely…" → 7. Mention the archive leg in the swapping/overlay section. |
| `docs/guide/01-ride-along.md` | `:6` "crossed six legs"; every "leg N of 6" sample → "of 7"; new `## Leg 5 · archive` section (with a waybill fence byte-identical to `tests/golden/archive.txt`); renumber `## Leg 5 · review` → 6 and `## Leg 6 · cleanup` → 7; tick strips `:250`, `:317`; `:358` "Six legs, every one stamped". |
| `docs/guide/02-glossary.md` | `:32-33` "There are six: …" → seven, list archive; `:40` "all six legs". |
| `docs/guide/03-reference.md` | `:26` "legs 3 and 4"; `:130` `leg` key enumeration gains `archive`; `:222-224` leg-number table (add 5 archive, review 6, cleanup 7). Document `/waybill:spec:archive` now running unattended (`:24`). |
| `docs/guide/README.md` | `:13` "through all six legs". |
| `CHANGELOG.md` | `## Unreleased` entry, `###` headline paragraph, **BREAKING:** (convention at `:32-34`): the route is now seven legs with `archive` between execute and review; an overlay that rebooks execute away from OpenSpec must also rebook `archive`; any execute stamp that reads active change directories must also accept an archived change (as `examples/superpowers-execute.md` now does). |

### Deleted Files

None.

### Not edited directly

`openspec/specs/help-card/spec.md:83-85` (stamp phrase per leg) and any other living spec that
enumerates the route (`command-surface`, `fleet`) change through **this docket's OpenSpec change
deltas**, written at the specify leg and folded in by this very archive leg — not by hand.

## Implementation Details

### Route entry and booking

**Pattern to follow**: `bookings/waybill-review.md` (model/effort/handover), `bookings/openspec-execute.md` (stampPath, default argument).

```yaml
---
leg: archive
command: /spec:archive
model: sonnet
effort: low
handover: through
stampPath: openspec/changes/archive/**/tasks.md
---
```

No `argument` (defaults to `change-id`, `src/waybill.js:22-26`), no `brief`. Body: what the leg does
(sync the change's delta specs into `openspec/specs/`, move it under `openspec/changes/archive/`,
commit), why it sits before review (the PR ships the archive with the code), and that an overlay which
rebooks execute away from OpenSpec must rebook this leg too.

**Implementation steps**:

1. Write the failing tests first (see Testing Requirements), then add the `LEGS` entry and the booking.
2. Add `tests/fixtures/archive.js`; move the active-ticked body there; switch `review.js` to an archived change.
3. `UPDATE_GOLDEN=1 node --test tests/` then read every golden diff.

**Feedback loop**:

- **Playground**: `tests/inference.test.js` cases table plus the new cases.
- **Experiment**: resolve (a) unticked active change → `execute`; (b) ticked active → `archive`, booking command `/spec:archive`, changeId `add-thing`; (c) archived only → `review`; (d) archived and a PR open (`forgePath('open')`) → `cleanup`; (e) a change archived on the trunk (inherited, not in the branch diff) with an active ticked change on the branch → still `archive`.
- **Check command**: `node --test --test-name-pattern='archive leg' tests/inference.test.js`

### `/spec:archive` unattended wrapper

**Pattern to follow**: `commands/spec/apply.md`; `commands/brief.md:12` and `commands/next.md:11` for naming non-Bash tools in `allowed-tools`.

```yaml
allowed-tools: Skill, Edit, Write, Bash(openspec:*), Bash(mkdir:*), Bash(mv:*), Bash(git add:*), Bash(git commit:*), Bash(git status:*)
```

Body additions (keep the existing `openspec/`-missing and cannot-resolve guards):

- Pass the change id to `opsx:archive` explicitly (`$ARGUMENTS`); if it is empty and more than one change is active, stop and report rather than choose.
- Pre-answer each prompt the skill raises, by name:
  - delta specs not yet synced → **"Sync now"**;
  - already synced → **"Archive now"**;
  - sync blocked (conflict) → **"Cancel"**, then report what blocked it and stop — never archive without syncing;
  - incomplete artifacts or unticked tasks → **cancel** and report; never confirm past the warning.
- After the move: `git add` the archived folder, the removed active folder and any synced `openspec/specs/**`, then `git commit` with a one-line message naming the change. If the commit fails, report it and stop — the archive stamp already passes on an uncommitted move, so the commit is what keeps review's clean-tree guard (`commands/review.md:44-47`) from tripping.
- End with `git status --porcelain` empty, and say so.

**Feedback loop**: none automatable — it is an agent prompt. Covered by the contract's greps and the dogfood judgment (Manual Testing).

### Help label

One key in `STAMP_LABELS` (`src/help.js:21`): `archive: 'change archived'`. Check: `node --test tests/help.test.js`.

### Example overlay

Swap `examples/superpowers-execute.md`'s `stampCmd` for `stampPath: openspec/changes/**/tasks.md`.
Add an inference case loading `examples/` as the overlay (pattern: `tests/commands.test.js:658-700`,
`tests/bookings-overlay.test.js:395`) and walking ticked-active → `archive` → archived → `review`.

## Testing Requirements

### Unit Tests

| Test File | Coverage |
| --- | --- |
| `tests/inference.test.js` | The four new `archive leg` cases plus updated expectations. |
| `tests/legs.test.js` | Seven ids in order; `BOOKABLE_IDS` includes `archive`. |
| `tests/waybill.test.js` | Archive golden renders leg 5 of 7, `/model sonnet`, `/effort low`, `/spec:archive add-thing`. |
| `tests/help.test.js` | Archive row reads `change archived`; page ≤ 45 lines. |
| `tests/guide.test.js` | (existing) `## Leg 5 · archive` heading exists and its fence matches `golden/archive.txt`. |

**New cases (titles must contain `archive leg`)**:

- `archive leg: a fully ticked active change resolves to archive` — booking command `/spec:archive`, changeId `add-thing`.
- `archive leg: an archived change of the docket's own resolves to review`.
- `archive leg: an overlay that rebooks execute away from OpenSpec without rebooking archive stalls at archive` — pins the BREAKING change (use an overlay whose execute stamp passes with no `openspec/` at all).
- `archive leg: the superpowers-execute example walks through archive to review`.
- Edge: a change archived on the trunk (committed on the base branch) does not stamp the archive leg for a branch whose own change is still active.

### Manual Testing

- [ ] Dogfood: on this docket's archive leg, start a session that loads the worktree's commands (`claude --plugin-dir <worktree>`; invoke `/waybill:spec:archive <change-id>`) — the installed plugin and `~/.claude/commands/spec/archive.md` still carry the old text. It finishes with no prompt; `git status --porcelain` is empty; `node bin/waybill next --json` (worktree) reports `"leg": "review"`.
- [ ] Read `commands/spec/archive.md` for the blocked-sync and incomplete-artifacts cancel paths (not exercised).
- [ ] Read every hit of `grep -rniE '\blegs? [0-9]' README.md src docs/guide` and confirm each names the right leg.

## Error Handling

| Error Scenario | Handling Strategy |
| --- | --- |
| Sync blocked by a delta conflict | Cancel, report the conflict, stop; docket stays on `archive`. |
| Incomplete artifacts / unticked tasks | Cancel and report; never confirm past the warning. |
| Archive target folder already exists (same date + id) | `opsx:archive` fails; report and stop. |
| `git commit` fails (hook, identity) | Report and stop; the operator commits by hand before review. |
| No change id and several active changes | Stop and report; do not pick one. |

## Failure Modes

| Component | Failure Mode | Trigger | Impact | Mitigation |
| --- | --- | --- | --- | --- |
| Archive stamp | Passes on an uncommitted move | `mv` lands, commit fails | Waybill reports `review` on a dirty tree | Wrapper treats a failed commit as a reported stop; review's clean-tree guard is the backstop. |
| Archive stamp | Inherited archive counted | Base branch archived a change | Would skip the leg | `stampPath` is diff-scoped; edge test pins it. |
| Route | Overlay stall | Overlay rebooks execute off OpenSpec, not archive | Docket stuck at `archive` forever | CHANGELOG BREAKING note; overlay-stall test. |
| Route | Execute un-stamps after archive | An execute stamp reading only active change dirs | Docket falls back to `execute` | Example switched to the diff-scoped `stampPath`; CHANGELOG names the pattern. |
| Fixtures | Review/cleanup fixtures silently land on archive | Fixtures still write an active ticked change | Tests pass for the wrong leg | `review.js` writes an archived change; cases assert the leg id, not just exit. |
| Goldens | Blind regeneration hides a regression | `UPDATE_GOLDEN=1` accepted without reading | Wrong output pinned | Diff every golden; only counts/strips/rows may move. |
| Wrapper | Permission prompt mid-run | A tool missing from `allowed-tools` | Leg not unattended | Allowed-tools grep; dogfood run. |

## Validation Commands

```bash
# Route order
node --input-type=module -e "const {LEGS}=await import('./src/legs.js'); process.exit(LEGS.map(l=>l.id).join()==='bay,ideate,specify,execute,archive,review,cleanup'?0:1)"

# New inference cases (≥4 passing)
node --test --test-reporter=tap --test-name-pattern='archive leg' tests/inference.test.js | grep -qE '^# pass ([4-9]|[1-9][0-9]+)$'

# Archive golden
grep -q 'leg 5 of 7 (archive)' tests/golden/archive.txt && grep -qx '/model sonnet' tests/golden/archive.txt && grep -qx '/effort low' tests/golden/archive.txt && grep -qx '/spec:archive add-thing' tests/golden/archive.txt

# Wrapper tools and prompt answers
f=$(grep -E '^allowed-tools:' commands/spec/archive.md); for t in 'Skill' 'Edit' 'Write' 'Bash(openspec' 'Bash(mkdir' 'Bash(mv' 'Bash(git add' 'Bash(git commit'; do printf '%s' "$f" | grep -qF "$t" || exit 1; done
grep -q 'Sync now' commands/spec/archive.md && grep -q 'Archive now' commands/spec/archive.md && grep -qi 'cancel' commands/spec/archive.md

# No six-leg prose
! grep -rniwE 'six legs|all six|there are six|of 6' README.md docs/guide src commands bookings

# Full suite (no lint/typecheck/build exists; CI is absent — this is the gate)
node --test tests/
```

## Rollout Considerations

- **Feature flag**: none — a route change ships whole.
- **Release**: the next release PR ships it, marked BREAKING in the CHANGELOG.
- **Rollback plan**: revert the PR; dockets already on `archive` fall back to `review` under six legs.
- **Leftover changes on main** (`add-fleet-verb`, `add-next-leg-brief`, `help-plugin-form`) are a separate chore PR; until it lands, any branch inherits them as active, which `discoverChangeId` already ignores.

---

_This spec is ready for implementation. Follow the patterns and validate at each step._
