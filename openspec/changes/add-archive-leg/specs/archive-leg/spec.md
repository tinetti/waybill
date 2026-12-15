## Purpose

Gives the waybill route an archive leg between execute and review. Every docket's OpenSpec change is
then synced into the living specs and archived in the same pull request as the code it describes,
instead of being left active on the trunk after the merge.

## ADDED Requirements

### Requirement: The route has an archive leg between execute and review

The route SHALL consist of seven legs, in this order: `bay`, `ideate`, `specify`, `execute`,
`archive`, `review`, `cleanup`. The `archive` leg SHALL be booking-owned: it is stamped by the
booking in force for it, and no fixed rule decides it. Every position and total the CLI renders
SHALL follow from this order. The archive leg is therefore leg 5 of 7, review is leg 6 and cleanup
is leg 7.

#### Scenario: The leg order
- **WHEN** the leg model is read
- **THEN** its ids are, in order, `bay,ideate,specify,execute,archive,review,cleanup`

#### Scenario: Archive is bookable
- **WHEN** a booking names `leg: archive`
- **THEN** the booking loader accepts it as a binding for a route leg

#### Scenario: The archive waybill's position
- **WHEN** a docket resolves to the archive leg
- **THEN** its waybill reads `leg 5 of 7 (archive)`

### Requirement: The shipped archive booking

Waybill SHALL ship a booking for the `archive` leg with these values:
- carrier `/spec:archive`;
- model `sonnet`;
- effort `low`;
- handover `through`;
- the default change-id argument;
- no brief.

Its stamp SHALL be the path glob `openspec/changes/archive/**/tasks.md`. A path stamp counts only
files in the branch's own diff against the default branch, so the leg is stamped only when this
docket archived a change.

#### Scenario: The rendered archive waybill
- **WHEN** a docket whose change is `add-thing` resolves to the archive leg under the built-in
  bookings
- **THEN** its waybill contains the exact lines `/model sonnet`, `/effort low` and
  `/spec:archive add-thing`

#### Scenario: The archive leg takes no brief
- **WHEN** the bookings are resolved
- **THEN** the archive booking declares no brief, and the waybill for the archive leg offers none

### Requirement: Inference resolves a docket around the archive leg

The docket's place on the route depends on the state of its OpenSpec change:

- A docket whose own active change still has an unticked task SHALL resolve to `execute`.
- A docket whose own active change has every task ticked, but which has not archived it on its
  branch, SHALL resolve to `archive`.
- A docket whose branch diff contains an archived change's `tasks.md`, and which has no active change
  of its own left, SHALL resolve past `archive` to `review`.
- A change archived on the default branch, and inherited rather than archived on the docket's
  branch, SHALL NOT stamp the archive leg.

#### Scenario: A fully ticked active change
- **WHEN** the docket's active change `add-thing` has every task ticked and no archived change is in
  the branch diff
- **THEN** the docket resolves to `archive`, the booking's command is `/spec:archive`, and the
  change id is `add-thing`

#### Scenario: The docket's own change is archived
- **WHEN** the branch diff contains `openspec/changes/archive/<date>-add-thing/tasks.md` with every
  task ticked, and no active change remains
- **THEN** the docket resolves to `review`

#### Scenario: Archived, and a request is open
- **WHEN** the docket's change is archived on its branch and a pull or merge request is open for the
  branch
- **THEN** the docket resolves to `cleanup`

#### Scenario: An archive inherited from the trunk
- **WHEN** a change was archived on the default branch, and the docket's own active change has every
  task ticked
- **THEN** the docket resolves to `archive`, not `review`

### Requirement: An overlay that rebooks execute must also rebook archive

The archive booking is replaced whole, like every booking. Waybill SHALL NOT skip the archive leg on
its own. An overlay that rebooks `execute` to a carrier that does not use OpenSpec, and does not
rebook `archive`, SHALL leave its dockets at the archive leg. The release notes SHALL name this as
a breaking change.

An execute stamp that reads only the active change directories un-stamps once the change is
archived, so it SHALL be widened to also accept an archived change. The shipped
`examples/superpowers-execute.md` overlay SHALL meet that rule.

#### Scenario: A non-OpenSpec execute overlay without an archive booking
- **WHEN** an overlay rebooks `execute` with a stamp that passes on a repository with no `openspec/`
  directory, and does not rebook `archive`
- **THEN** a docket whose execute stamp passes resolves to `archive`, and stays there

#### Scenario: The shipped superpowers-execute example
- **WHEN** the `examples/` directory is the bookings overlay, and the docket's active change has every
  task ticked
- **THEN** the docket resolves to `archive`. Once the change is archived on the branch, it resolves
  to `review`, not back to `execute`

### Requirement: `/spec:archive` runs unattended

The `/spec:archive` command SHALL archive the named change without asking the operator anything, and
leave the working tree clean.

1. Its permitted tools SHALL include the skill call, file edits and writes (the spec sync edits
   `openspec/specs/**`), `openspec`, `mkdir`, `mv`, `git add` and `git commit`.
2. It SHALL pass the change id to OpenSpec's archive skill explicitly. With no change id and more
   than one active change, it SHALL stop and report rather than choose one.
3. It SHALL pre-answer each of the archive skill's prompts:
   - **Sync now** when the delta specs are not yet synced;
   - **Archive now** when they are already synced;
   - **cancel**, followed by a report of what blocked it, when the sync is blocked, the artifacts
     are incomplete, or tasks are unticked. It SHALL never archive unsynced specs, and never confirm
     past an incomplete-work warning.
4. After the move it SHALL stage and commit the following, in one commit whose message names the
   change:
   - the archived change;
   - the removal of the active one;
   - any synced specs.

   If the commit fails it SHALL report the failure and stop. The archive stamp already passes on
   an uncommitted move, so the commit is what keeps the review leg from starting on a dirty tree.

#### Scenario: The permitted tools
- **WHEN** the `allowed-tools` line of `commands/spec/archive.md` is read
- **THEN** it contains `Skill`, `Edit`, `Write`, `Bash(openspec`, `Bash(mkdir`, `Bash(mv`,
  `Bash(git add` and `Bash(git commit`

#### Scenario: The pre-answered prompts
- **WHEN** the body of `commands/spec/archive.md` is read
- **THEN** it names `Sync now`, `Archive now`, and the cancel-and-report path

#### Scenario: An end-to-end archive
- **WHEN** the operator runs the archive leg of a docket whose change has every task ticked, from a
  session that loads this repository's commands
- **THEN** it finishes without a prompt, `git status --porcelain` is empty, and `waybill next`
  reports the `review` leg (a judgment check, confirmed by the operator's own run)

#### Scenario: A blocked sync
- **WHEN** the delta specs cannot be synced
- **THEN** nothing is archived, the operator is told what blocked the sync, and the docket stays on
  the archive leg

### Requirement: No prose describes a six-leg route

Every prose surface that counts or numbers the legs SHALL describe the seven-leg route. These
surfaces are the README, the guide, `src`, `commands` and `bookings`. The guide SHALL carry a
`## Leg 5 · archive` section whose waybill sample matches the archive golden. Its review and
cleanup sections SHALL be renumbered to 6 and 7.

#### Scenario: No six-leg wording remains
- **WHEN** `grep -rniwE 'six legs|all six|there are six|of 6' README.md docs/guide src commands bookings` is run
- **THEN** it finds nothing

#### Scenario: The guide's archive section
- **WHEN** the guide's per-leg sections are checked against the goldens
- **THEN** a `## Leg 5 · archive` heading exists, and its waybill fence is byte-identical to the
  archive golden
