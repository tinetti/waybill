## Why

Waybill's route is bay → ideate → specify → execute → review → cleanup. No leg archives the docket's
OpenSpec change: `commands/spec/archive.md` exists, but no booking names it. So every docket merges
with its change still active under `openspec/changes/`. That residue grows by one with every merge.
`main` already carries three shipped changes that are still active, and anything that scans for work
in flight (the operator, `/ideation:autopilot`) reads shipped work as unfinished.

## What Changes

- **BREAKING**: the route grows to seven legs. A new booking-owned `archive` leg sits between
  `execute` and `review`, so the archive ships in the same PR as the code it describes. Review
  becomes leg 6 and cleanup leg 7.
- New booking `bookings/openspec-archive.md` with these fields: carrier `/spec:archive`, `sonnet`,
  `low`, handover `through`, the default change-id argument, and no brief. It is stamped by
  `openspec/changes/archive/**/tasks.md` appearing in the branch's own diff.
- `/spec:archive` (`commands/spec/archive.md`) becomes an unattended carrier:
  - Its `allowed-tools` grows to cover the skill call, the spec-sync edits, the move and the commit.
  - Its body passes the change id explicitly.
  - Its body pre-answers every `opsx:archive` prompt. Unsynced deltas get **Sync now**. Already-synced
    deltas get **Archive now**. A blocked sync, incomplete artifacts or unticked tasks get **cancel
    and report**.
  - It commits the move, so review starts on a clean tree. A failed commit is a reported stop.
- **BREAKING** for overlays: an overlay that rebooks `execute` away from OpenSpec must also rebook
  `archive`, or the docket stalls at archive. An execute stamp that reads only the active change
  directories must also accept an archived change. To meet that, the shipped
  `examples/superpowers-execute.md` swaps its `stampCmd` for
  `stampPath: openspec/changes/**/tasks.md`.
- The help card labels the archive stamp `change archived` instead of the bare `tasks.md`, which
  would be indistinguishable from specify's row.
- All prose that numbers or counts the legs moves to seven: README, `docs/guide/01–03` and the guide
  README (which gains a `## Leg 5 · archive` section), the review booking's body, and comments in
  `src/fleet.js`. The comment at `src/doctor.js:173` is already wrong today, and gets fixed too.
- The test fixtures that model "work finished" as an active ticked change split in two:
  - a new `archive` fixture keeps the active ticked change;
  - the `review` fixture now writes an archived change.

  The goldens regenerate to "of 7".
- CHANGELOG gains an `## Unreleased` entry marked BREAKING. It names no version.

**Out of scope**:
- Archiving the three leftover changes on `main` (a separate chore PR).
- Waybill awareness of ideation streams, and any change to autopilot.
- Editing OpenSpec's own `opsx:archive` skill.
- Auto-skipping the leg for non-OpenSpec dockets.
- Dockets with more than one change.
- An example archive booking for non-OpenSpec overlays.

## Capabilities

### New Capabilities
- `archive-leg`: the archive leg's place in the route, how inference resolves a docket around it
  (ticked active change → archive; the docket's own archived change → review; an inherited archive
  never counts), its shipped booking, and the unattended `/spec:archive` carrier contract.

### Modified Capabilities
- `help-card`: the requirement "The route is generated from the leg model and the bookings in force"
  changes. Its stamp-phrase rule now covers fixed per-leg labels beyond the wrapper-owned legs, and
  its shipped-route scenario gains the `archive` row reading `change archived`.

## Impact

- **Code**: `src/legs.js` (the `LEGS` entry); `src/help.js` (`STAMP_LABELS`); comments in
  `src/fleet.js` and `src/doctor.js`. Inference (`src/inference.js`) and the booking loader
  (`src/bookings.js`) need no change.
- **Commands and bookings**: `commands/spec/archive.md`, plus the new `bookings/openspec-archive.md`
  and an edited `bookings/waybill-review.md`.
- **Examples**: `examples/superpowers-execute.md`.
- **Tests**:
  - Fixtures: a new `tests/fixtures/archive.js`, and a rewritten `tests/fixtures/review.js`.
  - Tables in the legs, inference, waybill, help, bookings, booking-swap and cli tests.
  - About 20 regenerated goldens, plus the new `archive.txt` and `archive.md`.
- **Docs**: `README.md`, `docs/guide/*`, `CHANGELOG.md`.
- **Operators**:
  - Dockets already past execute land on `archive` after upgrading.
  - Overlays that rebook execute must add an archive booking.
  - The installed plugin and `~/.claude/commands/spec/archive.md` keep the old wrapper text until the
    plugin is reinstalled or the links are refreshed.
