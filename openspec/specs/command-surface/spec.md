# command-surface Specification

## Purpose

Defines the verbs the tool offers, what each one answers on the trunk versus inside a bay, and the
exit contract callers and scripts can rely on.

## Requirements

### Requirement: `bay` replaces `start`

The verb that cuts a branch and its working tree SHALL be named `bay`, matching the name of the leg
it performs. **BREAKING**: `start` SHALL NOT be accepted, and no alias SHALL be provided.

`bay` SHALL behave identically to the former `start` in every other respect, including its argument,
its collision handling, and the block it prints on success.

#### Scenario: `bay` cuts a branch and working tree
- **WHEN** `bay feat/x` is run and neither the branch nor a bay for it exists
- **THEN** both are created and the waybill for the following leg is printed

#### Scenario: `start` is gone
- **WHEN** `start feat/x` is run
- **THEN** the command is rejected as unknown

### Requirement: The exit contract for `next`

`next` SHALL exit 0 if and only if it issued exactly one waybill. Both "no docket to report on" and
"more than one docket to choose between" SHALL exit 2, giving callers a single condition to test.

Non-zero cases SHALL print to standard output rather than standard error, because they are an
answer about the repository that terminal and `--json` callers read there.

#### Scenario: Exactly one docket
- **WHEN** `next` is run on the trunk and one bay exists
- **THEN** that docket's waybill is issued and the exit code is 0

#### Scenario: No dockets
- **WHEN** `next` is run on the trunk and no bays exist
- **THEN** no waybill is issued, the caller is pointed at `new`, and the exit code is 2

#### Scenario: Many dockets
- **WHEN** `next` is run on the trunk and three bays exist
- **THEN** the dockets are listed for selection, no waybill is issued, and the exit code is 2

### Requirement: `next` accepts a branch

`next` SHALL accept an optional positional branch, resolving against that branch's bay from anywhere
in the repository. When the named branch has no bay, the command SHALL say so and name the verb that
would create one.

#### Scenario: Naming a docket that exists
- **WHEN** `next feat/x` is run from the trunk and a bay for `feat/x` exists
- **THEN** that docket's waybill is issued and the exit code is 0

#### Scenario: Naming a branch with no bay
- **WHEN** `next feat/x` is run and no bay for `feat/x` exists
- **THEN** the output states that there is no bay for it and names `bay feat/x`

### Requirement: `next` accepts a leg after the branch

`next` SHALL also accept `<branch>/<leg>`. The whole argument SHALL be tried as a branch first;
only when no bay carries that branch and its last `/`-segment is a known leg id SHALL that segment
be read as the leg. In markdown output for a named docket, `next` SHALL print `ENTER BAY: <path>`
when the caller is not already in that bay (never for the `cleanup` leg), then `RUN: <command>
[<argument>]` — the booking's own command — when the named leg is the docket's next leg, or
`NEXT LEG: <leg>` when it is not. A docket with nothing left to hand off, or a leg with no booking,
SHALL get neither line. Markdown output SHALL print no `cd`, and a `transfer` handover for a docket
with a bay SHALL take `/waybill:next <branch>/<leg>` as its last command in place of the raw one,
with the runs annotation naming that raw command below it. Plain output is unchanged.

#### Scenario: Naming a docket and its next leg
- **WHEN** `next --markdown feat/x/ideate` is run from the trunk and `feat/x` is at the ideate leg
- **THEN** the output begins with `ENTER BAY:` and the bay's path, then `RUN:` and the ideate
  booking's command

#### Scenario: Naming a stale leg
- **WHEN** `next --markdown feat/x/specify` is run and `feat/x` is at the ideate leg
- **THEN** the output carries `NEXT LEG: ideate` and no `RUN:` line

#### Scenario: Naming a branch from outside its bay
- **WHEN** `next --markdown feat/x` is run from the trunk or from another bay
- **THEN** the output begins with `ENTER BAY:` and the path of `feat/x`'s bay, and carries no `RUN:`

#### Scenario: A branch whose last segment is a leg id
- **WHEN** a bay exists for `fix/specify` and `next --markdown fix/specify` is run
- **THEN** the argument resolves as the branch `fix/specify`, and no `RUN:` or `NEXT LEG:` is printed

#### Scenario: Asking where things stand moves nobody
- **WHEN** `next --markdown` is run on the trunk with one docket open and no argument
- **THEN** the handover's last command is `/waybill:next <branch>/<leg>` and no `ENTER BAY:` line is
  printed

### Requirement: `status` on the trunk is a fleet view

`status` on the trunk SHALL report every docket in flight with its branch and position, and SHALL
exit 0 without issuing a waybill. With no dockets open it SHALL say so in the plural.

Warnings raised while resolving any docket SHALL be attributed to the branch they came from, so a
docket that cannot determine its own position is named rather than blamed on the repository.

`status` SHALL remain free of options, and no second machine-readable surface SHALL be added for it.

#### Scenario: Dockets in flight
- **WHEN** `status` is run on the trunk with three bays open
- **THEN** all three are listed with their branch and leg, and the exit code is 0

#### Scenario: Nothing in flight
- **WHEN** `status` is run on the trunk with no bays open
- **THEN** the output reports that no dockets are open

#### Scenario: A docket that cannot be resolved
- **WHEN** resolving one docket raises a warning
- **THEN** the warning is reported against that docket's branch

#### Scenario: Inside a bay
- **WHEN** `status` is run inside a bay
- **THEN** it reports that bay's own position, unchanged from previous behavior

### Requirement: `new` behaves differently in a terminal and in a session

`new` SHALL begin an effort by issuing the waybill of the off-route `brainstorm` booking — the
conversation that decides whether to build, which is not a leg and claims no leg position — followed
by an `AFTER THE BRAINSTORM:` block carrying the `/waybill:bay <branch>` line that opens the docket.
Its two surfaces differ because only one of them has a session to act in:

- Run as a command line tool, `new` SHALL print that whole block, in the plain rendering
  defined by the `handover` capability, and stop.
- Run as a slash command, `new` SHALL show that block and then invoke only the last command in its
  NEXT block, the brainstorm booking's own command with whatever argument it carries. It SHALL NOT
  run `/clear`, `/model` or `/effort` from the block, nor the `/waybill:bay` line beneath it: the
  session running `new` is already the fresh one, its model and effort come from the slash command's
  own declaration, and the handoff is for after the brainstorm reaches a decision to build. Where
  the named command cannot be resolved, it SHALL say so and leave the waybill on screen as the
  instruction.

#### Scenario: Terminal invocation
- **WHEN** `new` is run from a terminal
- **THEN** the brainstorm's waybill and its `AFTER THE BRAINSTORM:` `/waybill:bay <branch>` handoff
  are printed and nothing is invoked

#### Scenario: Session invocation
- **WHEN** the slash command is run in a session
- **THEN** the waybill is shown and the brainstorm command it names is invoked in that same session

#### Scenario: Session invocation leaves the other commands alone
- **WHEN** the slash command is run and the NEXT block lists `/clear`, `/model` or `/effort` ahead of
  the brainstorm command, and the `/waybill:bay` handoff below it
- **THEN** none of them is run, and only the brainstorm command is invoked

#### Scenario: The named command is unavailable
- **WHEN** the slash command is run and the command it names cannot be resolved
- **THEN** the session reports that and leaves the waybill on screen as the instruction

#### Scenario: Run from inside a bay
- **WHEN** `new` is run from inside a bay
- **THEN** it warns that efforts begin on the trunk and proceeds anyway

### Requirement: `new` runs at the model and effort its booking names

Because a session cannot change its own model, the slash command that invokes the brainstorm SHALL
declare the model and effort the off-route `brainstorm` booking names, and the two SHALL be pinned
against each other so they cannot drift.

This is deliberately the opposite of the commands whose waybill is for the *next* session; those
SHALL continue to declare no model, so the booking's own choice is not overridden.

#### Scenario: The booking changes
- **WHEN** the brainstorm booking is changed to a different model or effort
- **THEN** the test suite reports that the command now disagrees with the booking

### Requirement: Verbatim rendering, with keyed exceptions

The session-facing commands that show a waybill for the next session, `/waybill:next` and
`/waybill:bay`, SHALL request the markdown form from the command line tool, show it verbatim, and
stop. The fences SHALL come from the tool's output, never from the session reformatting plain text,
and the session SHALL NOT wrap the output in a further fence.

The exceptions SHALL each be keyed on an exact literal at the start of a line in the output:

- the docket-selection heading (`/waybill:next` only): the session SHALL ask which docket is meant,
  re-run the command against that branch in the markdown form, and show *that* block verbatim —
  acting on no `ENTER BAY:` it carries, since a selection from `next`'s docket menu never switches;
- `ENTER BAY: <path>`: the session SHALL move into that path with `EnterWorktree`. In
  `/waybill:next`, if the move fails or is denied, it SHALL show a fenced `cd <path>` followed by the
  block verbatim, and stop without acting on any `RUN:` line. In `/waybill:bay`, the session SHALL
  show the block verbatim and then move; if the move fails or is denied, it SHALL say why in one
  line, show the block verbatim, and stop, with no `cd` fence, since no `RUN:` follows and the
  waybill's `/waybill:next` line still moves the next session;
- `RUN: <command> [<argument>]`: after a successful move, the session SHALL invoke that command with
  everything after it on the line as its argument, and never `/clear`, `/model` or `/effort`; a
  command it cannot resolve SHALL be named in one line, with no substitute run. Once the invoked
  command has finished, and only then, `/waybill:next` SHALL invoke `/waybill:brief` for the same
  docket and follow it, so the brief for whichever leg is now next is written while the session
  still holds the conversation;
- `NEXT LEG: <leg>`: the session SHALL say that the named leg is not next, show the block verbatim,
  and stop;
- `BRIEF: <leg> <path>`, in `/waybill:next` and `/waybill:bay` alike: before showing the block, the
  session SHALL ask, with a question offering to write it now or to skip, whether to write the brief
  for `<leg>`. On a yes it SHALL invoke `/waybill:brief` for that docket and follow it; on a skip it
  SHALL write nothing. Either way it SHALL then show the block verbatim and stop, after any move
  `/waybill:bay`'s `ENTER BAY:` asks for. The session SHALL NOT decide for itself whether a brief is
  due: it asks when the line is present and never otherwise.

`/waybill:bay` SHALL run no leg: entering the bay and writing its brief are the whole of its action,
and `/waybill:brief` SHALL be the only command it invokes.

Every tool these exceptions require SHALL be declared, since the permission list is restrictive and
an undeclared tool is silently unavailable. `/waybill:bay` SHALL therefore declare the tool that
moves the session and the tools that invoke another command, in addition to the one that asks.

#### Scenario: An ordinary waybill
- **WHEN** the block does not contain the selection heading
- **THEN** it is shown verbatim and the session stops

#### Scenario: A selection block
- **WHEN** the block contains the selection heading
- **THEN** the session asks which docket, re-runs against that branch in the markdown form, and
  shows the result verbatim

#### Scenario: A selection re-run never switches
- **WHEN** the re-run after a selection from `next`'s docket menu begins with `ENTER BAY:`
- **THEN** the session shows it verbatim, does not move, and stops

#### Scenario: A pasted `<branch>/<leg>` from the main checkout
- **WHEN** the block begins with `ENTER BAY:` and then `RUN:`
- **THEN** the session enters the bay and invokes the `RUN:` command there

#### Scenario: The bay cannot be entered
- **WHEN** the move into the `ENTER BAY:` path fails or is denied in `/waybill:next`
- **THEN** the session shows `cd <path>` and the block, and runs nothing

#### Scenario: Cutting a bay from a session
- **WHEN** `/waybill:bay` is run from the main checkout
- **THEN** the markdown form is requested and shown verbatim, with each handover command in its own
  fence, the session moves into the bay with `EnterWorktree`, and no leg runs

#### Scenario: Picking a branch from `bay`'s menu
- **WHEN** `/waybill:bay` is run with no branch and the re-run for the chosen branch carries
  `ENTER BAY:`
- **THEN** the session shows the re-run verbatim and moves into that bay

#### Scenario: `bay` cannot enter its bay
- **WHEN** `/waybill:bay`'s move into the `ENTER BAY:` path fails or is denied
- **THEN** the session says why in one line, shows the block verbatim with no `cd` fence, and stops

#### Scenario: A run line with a context suffix
- **WHEN** the block carries `RUN: /ideation:ideation Brief: <path> (read first) · branch feat/x · …`
- **THEN** the session invokes `/ideation:ideation` with the whole remainder of the line as its
  argument

#### Scenario: A brief after a run-mode leg
- **WHEN** the command a `RUN:` line named has finished
- **THEN** the session invokes `/waybill:brief` for that docket, and not before the command's own
  work is done

#### Scenario: The brief prompt after cutting a bay
- **WHEN** `/waybill:bay feat/x` prints a block carrying `BRIEF: ideate <path>` and I answer yes
- **THEN** `/waybill:brief feat/x` is invoked, the brief is written, the block is then shown
  verbatim, and the session moves into the bay

#### Scenario: Skipping the brief
- **WHEN** the block carries a `BRIEF:` line and I answer skip
- **THEN** nothing is written and the block is shown verbatim

#### Scenario: No brief line, no prompt
- **WHEN** the block carries no `BRIEF:` line
- **THEN** the session asks nothing about a brief

### Requirement: `next` and `bay` offer a paste-ready markdown form

`next` and `bay` SHALL accept a `--markdown` option that prints the waybill in the markdown rendering
defined by the `handover` capability, in place of the plain one. On `next` it SHALL apply to every
path that issues a waybill: inside a bay, `next <branch>`, and the trunk with exactly one docket
open. Output that issues no waybill (the no-dockets message, the docket-selection menu, and the
no-bay message) SHALL be unchanged by the option.

`--json` and `--markdown` together SHALL be rejected with exit 2 and an error stating that the two
cannot be combined. The check SHALL run before the repository is looked up, so the same error is
given inside and outside a repository.

With `--markdown`, `bay` SHALL print its own heading (the bay created, the bay already existing, or
the operator already standing in it) as a paragraph, followed by the markdown waybill. It SHALL print
no `cd`. Between the heading and the waybill it SHALL print `ENTER BAY: <path>` naming the bay,
unless the operator is already standing in that bay or the docket's next leg is `cleanup`. It SHALL
print no `RUN:` and no `NEXT LEG:` line. The waybill's handover still ends in
`/waybill:next <branch>/<leg>`, which moves the next session into the bay.

`new` SHALL NOT accept `--markdown`. It continues to reject every argument.

#### Scenario: Markdown inside a bay
- **WHEN** `next --markdown` is run inside a bay
- **THEN** the markdown waybill is printed and the exit code is 0

#### Scenario: Markdown for a named branch from the trunk
- **WHEN** `next --markdown feat/x` is run from the trunk and a bay for `feat/x` exists
- **THEN** the markdown waybill is printed after an `ENTER BAY:` line naming that bay, and no `cd`
  fence is printed

#### Scenario: Markdown with several dockets open
- **WHEN** `next --markdown` is run on the trunk with three bays open
- **THEN** the docket-selection menu is printed exactly as without the option, and the exit code is 2

#### Scenario: Conflicting output modes
- **WHEN** `next --json --markdown` is run
- **THEN** the command exits 2 and the error says `--json` and `--markdown` cannot be combined

#### Scenario: A misspelled option is still unknown
- **WHEN** `next --markdown --jsonn` is run
- **THEN** the command rejects `--jsonn` as an unknown option

#### Scenario: Cutting a bay in markdown
- **WHEN** `bay --markdown feat/x` is run from the trunk
- **THEN** the heading names the new bay, `ENTER BAY:` and the bay's path follow it, then the
  markdown waybill, and no `cd` fence and no `RUN:` line is printed

#### Scenario: Finding a bay in markdown
- **WHEN** `bay --markdown feat/x` is run from the trunk and the bay already exists
- **THEN** the heading says the bay already exists, and `ENTER BAY:` and the bay's path follow it

#### Scenario: Markdown from inside the bay
- **WHEN** `bay --markdown feat/x` is run from inside the `feat/x` bay
- **THEN** the heading says the operator is already inside it, the markdown waybill follows, and no
  `ENTER BAY:` line is printed

#### Scenario: A bay whose next leg is cleanup
- **WHEN** `bay --markdown feat/x` is run from the trunk and `feat/x`'s next leg is `cleanup`
- **THEN** no `ENTER BAY:` line is printed, since cleanup is about to remove the bay

#### Scenario: `new` refuses the option
- **WHEN** `new --markdown` is run
- **THEN** the option is rejected as unknown

### Requirement: The usage lists every command, and grows by one row

`--help` SHALL list every subcommand the tool accepts, `fleet`, `doctor` and `help` included. Adding a
subcommand SHALL add exactly one row to the Commands block of the usage, appended after the rows
already there. A subcommand's own options SHALL be listed in the Options block, naming the verb they
apply to. Every pre-existing Commands row SHALL remain byte-identical.

#### Scenario: The usage after adding `fleet`
- **WHEN** `--help` is run
- **THEN** the Commands block contains the four original verbs' rows unchanged and in order, plus
  one row for `fleet` and one for `help`, and the Options block has gained only `--depth`

#### Scenario: Only one line was added per command
- **WHEN** the usage is compared with the usage from before `fleet` existed
- **THEN** the only differences in the Commands block are one added line and the reworded `help`
  row, which names how many verbs the page describes

### Requirement: `brief` names where the next leg's brief goes

The tool SHALL offer a `brief [<branch>]` verb that answers one question: where does the brief for
this docket's next leg go, and what should it say. It SHALL write no brief itself.

`brief` SHALL resolve its docket the way `next` does: inside a bay it answers for that bay; given a
branch it answers for that branch's bay from anywhere in the repository; on the trunk with exactly
one docket open it answers for that docket. A `<branch>/<leg>` argument SHALL be accepted, and its
leg SHALL be ignored — the leg briefed is always the docket's next leg, as the repository reports it
at the moment `brief` runs, with bookings resolved from the bay.

When the next leg is brief-taking, `brief` SHALL make the handoff directory ready (see the next
requirement), print these three lines in this order, and exit 0:

- `BRIEF FOR: <leg>`
- `WRITE TO: <absolute path>`, the path being `<bay>/.waybill/handoff/<leg>.html`
- `GUIDANCE: <the booking's brief value, verbatim>`

When the next leg is not brief-taking, `brief` SHALL print `NOTHING TO BRIEF: <leg> takes no brief`,
create nothing, and exit 0. When every leg is complete it SHALL print
`NOTHING TO BRIEF: every leg is complete`, create nothing, and exit 0. Neither is an error, because
an automatic caller reaches both in the ordinary course of a route.

When no docket can be resolved — no dockets open, the named branch has no bay, or more than one
docket is open and none was named — `brief` SHALL print one line on standard output saying so and
naming the way forward, create nothing, and exit 2. It SHALL NOT print the docket-selection menu.
An unknown option, or more than one positional argument, SHALL be rejected with exit 2.

Running `brief` again for the same leg SHALL print the same lines and change nothing. An existing
brief file SHALL be left untouched by the verb.

#### Scenario: From the trunk, right after cutting the bay
- **WHEN** `brief feat/x` is run from the trunk, a bay for `feat/x` exists, and its next leg is
  `ideate`
- **THEN** the output is `BRIEF FOR: ideate`, `WRITE TO: <bay>/.waybill/handoff/ideate.html` and a
  `GUIDANCE:` line carrying the ideate booking's `brief` value, and the exit code is 0

#### Scenario: Inside the bay with no argument
- **WHEN** `brief` is run inside a bay whose next leg is `specify`
- **THEN** the output names `specify` and `<bay>/.waybill/handoff/specify.html`, and the exit code
  is 0

#### Scenario: A leg token does not choose the target
- **WHEN** `brief feat/x/ideate` is run and `feat/x`'s next leg is `specify`
- **THEN** the output is for `specify`

#### Scenario: The next leg takes no brief
- **WHEN** `brief` is run inside a bay whose next leg is `execute`
- **THEN** the output is `NOTHING TO BRIEF: execute takes no brief`, no `.waybill/handoff/`
  directory is created, and the exit code is 0

#### Scenario: Every leg complete
- **WHEN** `brief feat/x` is run and `feat/x` has no next leg
- **THEN** the output is `NOTHING TO BRIEF: every leg is complete` and the exit code is 0

#### Scenario: A branch with no bay
- **WHEN** `brief feat/x` is run and no bay for `feat/x` exists
- **THEN** one line states that there is no bay for it and names `bay feat/x`, and the exit code
  is 2

#### Scenario: Several dockets and none named
- **WHEN** `brief` is run on the trunk with three bays open
- **THEN** one line says to name a docket with `brief <branch>`, no menu is printed, and the exit
  code is 2

#### Scenario: Run twice
- **WHEN** `brief feat/x` is run twice in succession
- **THEN** both runs print the same three lines and exit 0

### Requirement: Briefs live in the bay and stay out of git

`brief` SHALL keep briefs in `<bay>/.waybill/handoff/`. When it makes that directory ready it SHALL
ensure the directory exists and contains a `.gitignore` whose whole content is `*`, so the directory
ignores itself and no ignore file outside it is created or edited.

With a brief written there, `git status --porcelain` in the bay SHALL report nothing for the
directory, and the bay SHALL remain removable with `git worktree remove` without `--force`.

#### Scenario: The handoff directory ignores itself
- **WHEN** `brief feat/x` has run for a brief-taking leg
- **THEN** `<bay>/.waybill/handoff/.gitignore` exists and contains `*`, and the repository's other
  ignore files are unchanged

#### Scenario: A brief does not dirty the bay
- **WHEN** a brief file is written at the `WRITE TO:` path in an otherwise clean bay
- **THEN** `git status --porcelain` in that bay prints nothing

#### Scenario: Cleanup still removes the bay
- **WHEN** a bay holding a brief is removed with `git worktree remove <bay>` and no `--force`
- **THEN** the removal succeeds

### Requirement: `/waybill:brief` writes the brief from the conversation

A session-facing `/waybill:brief` command SHALL run the `brief` verb, passing its argument through
only when one was given, and act on the literals the verb prints:

- `WRITE TO: <path>`: the session SHALL write one self-contained HTML document to exactly that path,
  following the `GUIDANCE:` line, and then confirm in one line what was written, for which leg, and
  where. An existing brief at that path SHALL be overwritten.
- `NOTHING TO BRIEF:`: the session SHALL relay that line and stop, writing nothing.
- a final `waybill: exited N` line: the session SHALL relay the output verbatim and stop, writing
  nothing.

The brief's content SHALL be drawn only from the current conversation. The session SHALL NOT invent
content to fill a section: a section with nothing behind it SHALL be left out, because the session
that reads the brief cannot tell an invented section from a real one.

The command SHALL declare the tool that writes files, since the permission list is restrictive and an
undeclared tool is silently unavailable. It SHALL declare no model and no effort.

#### Scenario: Writing a brief
- **WHEN** `/waybill:brief feat/x` is run and the verb prints `WRITE TO: <path>`
- **THEN** an HTML file exists at `<path>` afterwards and the session names the leg and the path in
  one line

#### Scenario: Nothing to brief
- **WHEN** the verb prints `NOTHING TO BRIEF: execute takes no brief`
- **THEN** the session relays that line, writes no file, and stops

#### Scenario: The verb fails
- **WHEN** the output ends with `waybill: exited 2`
- **THEN** the session shows the output verbatim and writes no file

#### Scenario: A thin conversation
- **WHEN** the conversation settled a decision but recorded no rejected alternatives
- **THEN** the brief has no rejected-alternatives section, rather than an invented one

### Requirement: Five verbs, each naming one thing

The command surface SHALL consist of exactly five verbs that act on or report about dockets, plus
commands that report on something other than a docket:

| Verb | Answers |
| --- | --- |
| `new` | how do I begin an effort at all |
| `bay <branch>` | cut the branch and working tree for this docket |
| `next [<branch>]` | what comes next on this docket |
| `status` | where does this docket, or the repository, stand |
| `fleet [--depth <n>]` | what is in flight everywhere at or below here |

| Reports on something else | Answers |
| --- | --- |
| `help` | what is the route, what do the words mean, and what are the verbs |
| `doctor` | can this machine run the route, and what fixes each gap |

Each verb SHALL answer exactly one of those questions. No verb may change which question it answers
based on the checked-out branch.

A command in the second table SHALL answer no question about any docket. Its output SHALL NOT vary
with the branch, the worktree, or which dockets are open. Adding one SHALL NOT change the behavior
of any of the verbs. The count of five is a count of docket verbs, so a command that reports on the
machine or on the surface itself does not raise it.

`status` and `fleet` both report position, and the boundary between them is the repository. `status`
SHALL answer only for the repository the caller is standing in, and SHALL continue to choose between
one docket's position and that repository's fleet by where the caller stands rather than by a flag.
`fleet` SHALL answer for every repository at or below the working directory. Adding `fleet` SHALL
NOT change anything `status` prints.

#### Scenario: `next` no longer doubles as an entry point
- **WHEN** `next` is run on the trunk with no dockets open
- **THEN** it does not issue the off-route brainstorm's waybill, and instead points the caller at
  `new`

#### Scenario: The reference command is not a verb
- **WHEN** `help` is run on the trunk, inside a bay, or outside any repository
- **THEN** it prints the same reference page and never issues a waybill or reports a position

#### Scenario: `fleet` answers outside a repository
- **WHEN** `fleet` is run from a directory that is in no git repository
- **THEN** it searches the directories below it, reports every repository with an open docket, and
  exits 0 rather than refusing the way `new`, `bay`, `next` and `status` do

#### Scenario: `fleet` narrows to one repository from inside one that has work in flight
- **WHEN** `fleet` is run from anywhere inside a checkout that has a docket open
- **THEN** it reports that repository's open dockets and no others

#### Scenario: `fleet` walks through a checkout that has nothing in flight
- **WHEN** `fleet` is run from inside, or above, a checkout with no docket open — a projects
  directory kept under version control
- **THEN** it counts that checkout as scanned and goes on to report the repositories beneath it,
  rather than stopping there and reporting nothing
