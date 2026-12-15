# handover Specification

## Purpose
Defines what a waybill's NEXT block hands the next session: which commands it lists, their order,
and how that list is rendered for a terminal and for a chat client that copies one command at a time.

## Requirements

### Requirement: The handover is a list of commands

When the current leg has a booking, the NEXT block SHALL present the handover as commands, in this
order:

1. `/clear`, only when the booking's `handover` is `transfer`
2. `/model <model>`, always, with the booking's `model` value passed through verbatim
3. `/effort <effort>`, only when the booking declares an `effort`. No default SHALL ever be supplied.
4. The leg command, with its argument appended exactly as before: omitted, with no trailing space,
   when the repository cannot supply it

A `handover` of `through`, or none at all, SHALL add no command. Any other `handover` value SHALL add
no command and SHALL instead be shown verbatim as prose ahead of the commands, so a booking can still
ask for something the tool never anticipated.

The same list SHALL drive every rendering, so no two renderings of one waybill can disagree about
which commands the handover needs. The one sanctioned difference is the markdown rendering of a
`transfer` leg for a docket with a bay, whose last command SHALL be `/waybill:next <branch>/<leg>`
in place of the leg command: `/clear` drops a session back to the main checkout, and only that line
carries it back into the bay.

#### Scenario: A transfer leg with a declared effort
- **WHEN** the current leg's booking reads `handover: transfer`, `model: opus`, `effort: high` and
  command `/spec:apply` with change id `add-thing`
- **THEN** the commands are `/clear`, `/model opus`, `/effort high`, `/spec:apply add-thing`, in
  that order

#### Scenario: A through leg
- **WHEN** the current leg's booking reads `handover: through`
- **THEN** no `/clear` command is listed

#### Scenario: No handover declared
- **WHEN** the current leg's booking declares no `handover`
- **THEN** no `/clear` command is listed and no prose line is shown

#### Scenario: No effort declared
- **WHEN** the current leg's booking declares no `effort`
- **THEN** no `/effort` command is listed

#### Scenario: A model value carrying a qualifier
- **WHEN** the booking reads `model: opus[1m]`
- **THEN** the command listed is `/model opus[1m]`

#### Scenario: An argument the repository cannot supply
- **WHEN** the booking's argument resolves to nothing, as the change id does before a change exists
- **THEN** the leg command is listed bare, with no trailing space

#### Scenario: A custom handover
- **WHEN** the booking reads `handover: hand the laptop to Dave`
- **THEN** that text is shown verbatim ahead of the commands, and no `/clear` command is listed

### Requirement: Plain rendering lists one command per line

In the plain rendering, the default for every verb that issues a waybill, the NEXT block SHALL list
each command on its own line with no indentation, so each line can be copied whole. The block SHALL NOT
contain the former `└ <model> · <effort>` caption, nor any `then run:` or `run:` line.

Custom handover prose SHALL be one indented line between `NEXT:` and the first command. The booking
body SHALL follow the commands after one blank line, indented as before, with no trailing whitespace
on any line.

The complete-docket message, the no-booking message and the indented `cd` line under `IN BAY:` SHALL
keep their existing form.

#### Scenario: An execute leg in a terminal
- **WHEN** `waybill next` prints the waybill for a transfer leg booked with `model: opus`,
  `effort: high` and `/spec:apply` against change `add-thing`
- **THEN** the lines after `NEXT:` are exactly `/clear`, `/model opus`, `/effort high`,
  `/spec:apply add-thing`, each unindented, followed by a blank line and the indented booking body

#### Scenario: No caption survives
- **WHEN** any waybill is printed in plain form
- **THEN** no line contains `└ ` and no line contains `then run:`

#### Scenario: Every leg complete
- **WHEN** the docket has no current leg
- **THEN** the NEXT block reads `nothing to hand off — every leg is complete`, byte-identical to the
  previous output

#### Scenario: A docket resolved from outside its bay
- **WHEN** `waybill next` is run from the trunk and the one open docket's bay is elsewhere
- **THEN** the `IN BAY:` section still carries the indented `cd <path>` line

### Requirement: Markdown rendering gives each command its own fence

In the markdown rendering, each command SHALL sit alone in its own fence: a bare opening fence line,
the one command line, and a closing fence line. No fence SHALL hold more than one command, and
nothing but the command SHALL appear inside a command fence. The fences SHALL follow the command
order defined above.

A `**NEXT**` line SHALL introduce the fences and tell the reader to paste each block on its own, in
order.

#### Scenario: An execute leg in markdown
- **WHEN** the markdown waybill is rendered for the transfer leg booked with `model: opus`,
  `effort: high` and `/spec:apply` against change `add-thing`, for a docket with no bay
- **THEN** `/clear`, `/model opus`, `/effort high` and `/spec:apply add-thing` each appear on a line
  whose previous and next lines are both a bare fence

#### Scenario: An execute leg with a bay in markdown
- **WHEN** the same waybill is rendered for docket `feat/thing`, which has a bay
- **THEN** the fenced commands are `/clear`, `/model opus`, `/effort high` and
  `/waybill:next feat/thing/execute`

#### Scenario: Model and effort are never fenced together
- **WHEN** a booking declares both a model and an effort
- **THEN** `/model` and `/effort` are in two separate fences

### Requirement: Markdown document shape

The markdown rendering SHALL be a complete markdown document with the following sections, separated
by one blank line:

- **Keyed lines**: the `ENTER BAY:`, `RUN:` and `NEXT LEG:` lines the `command-surface` capability
  defines, and the `BRIEF:` line, present only on a display run with an unwritten brief; each a
  paragraph of its own. `ENTER BAY:` is present when `next` was given a docket by name, or when
  `bay` cut or found the bay, and the operator is not already standing in it and, for `bay`, the
  docket's next leg is not `cleanup`; `RUN:` and `NEXT LEG:` are present only when `next` was given
  a leg as well. `ENTER BAY:` SHALL come first when present, and `BRIEF:` SHALL never share a
  document with `RUN:` or `NEXT LEG:`.
- **Position**: the same header and leg-strip lines as the plain rendering, inside a `text` fence so
  their line breaks survive. With no docket open, only the header is shown.
- **NEXT**: the introducing line, any custom handover prose as a plain paragraph, then the command
  fences.
- **Runs annotation**: ``→ runs `<command>` `` as a plain paragraph after the last command fence,
  present exactly when that fence carries `/waybill:next <branch>/<leg>` in place of the leg's own
  command. It names what the wrapper will run, which is otherwise the one part of a booking the
  handover does not show. It SHALL NOT be fenced, and SHALL NOT begin with a keyed prefix: a fence
  reads as another block to paste, and a `RUN:` line is one a session invokes.
- **Booking body**: unindented prose, after the runs annotation where there is one and after the last
  command fence otherwise.
- **IGNORED BY GIT** and **WARNINGS**: each a bold heading followed by `- ⚠ …` bullets, with the same
  text and order as the plain rendering, WARNINGS last.

When there is no current leg, or no booking for it, the NEXT section SHALL state that in one line with
no fences. The document SHALL end with exactly one newline. It SHALL contain no `cd`: a session cannot
act on one, and the plain rendering keeps it for the shell.

#### Scenario: Position survives markdown rendering
- **WHEN** a markdown waybill is rendered for a docket with completed legs
- **THEN** the header and every strip line appear, one per line, inside a single `text` fence

#### Scenario: Resolved from the trunk
- **WHEN** the markdown waybill is rendered for a docket whose bay the operator is not standing in
- **THEN** no IN BAY section and no `cd` appear, a transfer handover's last command is
  `/waybill:next <branch>/<leg>`, and the runs annotation names the leg's own command below it

#### Scenario: A handover with no wrapper carries no annotation
- **WHEN** the markdown waybill is rendered for a through leg, or for a transfer leg on a docket with
  no bay — the cases whose last fence already holds the leg's own command
- **THEN** no `→ runs` line appears anywhere in the document

#### Scenario: Findings in markdown
- **WHEN** a paper path is ignored by git and a warning was raised
- **THEN** both appear as `- ⚠` bullets under bold headings, WARNINGS after IGNORED BY GIT

#### Scenario: Nothing to hand off
- **WHEN** the markdown waybill is rendered for a docket with every leg complete
- **THEN** the NEXT section says there is nothing to hand off and contains no fence

#### Scenario: A bay asks to be entered
- **WHEN** the markdown waybill is rendered for `bay`, from outside a bay it cut or found
- **THEN** the document begins with `ENTER BAY:` and the bay's path, and carries no `RUN:` or
  `NEXT LEG:` line

#### Scenario: A brief line sits with the keyed lines
- **WHEN** a display-run markdown waybill carries a `BRIEF:` line
- **THEN** it is a paragraph of its own above the position fence, after any `ENTER BAY:` line

### Requirement: The change is render-only

Neither rendering SHALL change what the tool infers. `next --json` output SHALL be unchanged, and
surfaces that carry no handover commands SHALL be byte-identical to their previous output: the
docket-selection menu, `status` inside a bay, the fleet view (including the empty fleet), and the
complete-docket waybill.

#### Scenario: Machine-readable output is untouched
- **WHEN** `next --json` is run in any state
- **THEN** its output is identical to the output before this change

#### Scenario: Non-handover surfaces are untouched
- **WHEN** the selection menu, `status`, the fleet view or the complete-docket waybill is rendered
- **THEN** the output is byte-identical to the output before this change

### Requirement: A booking marks its leg as brief-taking

A booking MAY declare a `brief` key: a single line of free-text guidance telling the author of a
brief what the leg's command needs to know. A leg SHALL be brief-taking if and only if the booking in
force for it declares a non-empty `brief`. The value SHALL be passed through verbatim and SHALL NOT
be validated against any list.

An overlay booking replaces the built-in whole, as for every other key: an overlay that omits `brief`
makes its leg not brief-taking, and an overlay that adds `brief` to any leg makes that leg
brief-taking.

The stock `ideate` and `specify` bookings SHALL declare `brief`. No other stock booking SHALL.

#### Scenario: A stock brief-taking leg
- **WHEN** the built-in bookings are loaded
- **THEN** the `ideate` and `specify` bookings each carry a non-empty `brief`, and `bay`, `execute`,
  `review`, `cleanup` and the off-route `brainstorm` carry none

#### Scenario: An overlay drops the key
- **WHEN** an overlay rebooks `ideate` without a `brief` key
- **THEN** `ideate` is not brief-taking for that checkout

#### Scenario: An overlay adds the key
- **WHEN** an overlay rebooks `execute` with `brief: what the proposal left open`
- **THEN** `execute` is brief-taking for that checkout, with that guidance

### Requirement: The run line carries the brief and Waybill's context

When the markdown rendering prints a `RUN:` line for a brief-taking leg, the line SHALL be the
booking's own command and argument followed by a context suffix, all on one line. The suffix SHALL
consist of these fields, in this order, joined by ` · `:

1. `Brief: <absolute path> (read first)` when a brief file exists for that leg in the docket's bay,
   and `Brief: none written` when it does not
2. `branch <branch>`
3. `bay <absolute path>`
4. `ideation <directory>`, omitted when the docket has no ideation directory
5. `skipped <leg>[,<leg>…]`, omitted when no leg was skipped
6. `next after this session: <leg>`, omitted when no leg follows

The brief's path SHALL be `<bay>/.waybill/handoff/<leg>.html`, where `<leg>` is the leg that reads
it. The line SHALL contain no newline, whatever the booking or the repository supplies.

A `RUN:` line for a leg that is not brief-taking SHALL carry no suffix and SHALL be byte-identical to
its previous output. The runs annotation (``→ runs `<command>` ``) SHALL continue to name the
booking's bare command and argument, with no suffix.

#### Scenario: A brief has been written
- **WHEN** `next --markdown feat/x/ideate` is run, `feat/x` is at the ideate leg, and
  `<bay>/.waybill/handoff/ideate.html` exists
- **THEN** the `RUN:` line reads `RUN: /ideation:ideation Brief: <bay>/.waybill/handoff/ideate.html
  (read first) · branch feat/x · bay <bay> · next after this session: specify`, on one line

#### Scenario: No brief has been written
- **WHEN** the same command is run and no brief file exists for `ideate`
- **THEN** the `RUN:` line carries `Brief: none written` in place of the path, followed by the same
  remaining fields, and names no file under `.waybill/handoff/`

#### Scenario: The specify leg
- **WHEN** `next --markdown feat/x/specify` is run, `feat/x` is at the specify leg with its contract
  under `docs/ideation/thing/`, and `<bay>/.waybill/handoff/specify.html` exists
- **THEN** the `RUN:` line begins `RUN: /spec:propose Brief: <bay>/.waybill/handoff/specify.html
  (read first)` and its suffix includes `ideation docs/ideation/thing`

#### Scenario: A leg that takes no brief
- **WHEN** `next --markdown feat/x/execute` is run and `feat/x` is at the execute leg
- **THEN** the `RUN:` line is the booking's command and argument alone, identical to the output
  before this change

#### Scenario: The annotation stays bare
- **WHEN** a markdown waybill is rendered for a brief-taking transfer leg on a docket with a bay
- **THEN** the runs annotation names the booking's command with no `Brief:` text

### Requirement: A display run announces an unwritten brief

When the markdown rendering issues a waybill without a `RUN:` line — a display run — and the
docket's next leg is brief-taking, the docket has a bay, and no brief file exists for that leg, the
document SHALL carry the keyed line `BRIEF: <leg> <absolute path>`, naming the leg and the path its
brief would be written to.

The line SHALL NOT appear when the next leg is not brief-taking, when the docket has no bay, when a
brief already exists for that leg, when there is no next leg, or on any run that prints `RUN:` or
`NEXT LEG:`. The plain rendering and `next --json` SHALL never carry it.

#### Scenario: Handing off to ideate from a fresh bay
- **WHEN** `bay --markdown feat/x` cuts a new bay and the next leg is `ideate`
- **THEN** the output carries `BRIEF: ideate <bay>/.waybill/handoff/ideate.html`

#### Scenario: Handing off to specify
- **WHEN** `next --markdown` is run inside a bay whose next leg is `specify` and no brief exists
- **THEN** the output carries `BRIEF: specify <bay>/.waybill/handoff/specify.html`

#### Scenario: The brief is already there
- **WHEN** the same command is run and `<bay>/.waybill/handoff/specify.html` exists
- **THEN** no `BRIEF:` line appears

#### Scenario: The next leg takes no brief
- **WHEN** `next --markdown` is run inside a bay whose next leg is `execute`
- **THEN** no `BRIEF:` line appears

#### Scenario: A docket with no bay
- **WHEN** `next --markdown` is run on a feature branch checked out in the main checkout
- **THEN** no `BRIEF:` line appears

#### Scenario: A run-mode waybill
- **WHEN** `next --markdown feat/x/ideate` prints a `RUN:` line
- **THEN** no `BRIEF:` line appears, whether or not a brief exists
