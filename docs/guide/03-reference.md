# The reference

The back of the clipboard. Tables, not stories. Find your row, read it, get back to work.

## Slash commands

What you can type in a Claude Code session once the plugin is in.

| Command | What it does | Argument |
| --- | --- | --- |
| `/waybill:new` | Shows the off-route brainstorm's waybill, runs the command it names in this session, and ends with a `/waybill:bay` handoff | none |
| `/waybill:bay` | Cuts the branch and its bay, then hands off the next leg | `[<branch>]`; leave it off to pick from a list of branches |
| `/waybill:next` | Where this docket stands, and the waybill for the next leg. Given a leg, it moves the session into that docket's bay and runs the leg | `[<branch>[/<leg>]]`, e.g. `feat/thing/execute` |
| `/waybill:status` | Where this docket stands, or the whole fleet from the trunk | none |
| `/waybill:brief` | Writes the brief the next leg's session will read, from this conversation, to the path the CLI names. Says so and writes nothing when the next leg takes no brief | `[<branch>]`; leave it off inside the bay |
| `/waybill:fleet` | Every open docket in every repository at or below the working directory, with progress, age, idle time, stacking, and the tmux pane sitting in each bay | `[--depth <n>]` |
| `/waybill:doctor` | Every prerequisite the route needs on this machine, each gap with its fix | none |
| `/waybill:help` | The route, the words and the verbs on one screen | none |
| `/waybill:review` | Pushes the branch and opens its pull or merge request, then hands it to a reviewer. Needs `gh` or `glab`; neither is mandatory | none |
| `/waybill:cleanup` | Checks with plain git that the branch is merged, then removes its bay and deletes the branch | `<branch>` |
| `/waybill:spec:explore` | OpenSpec explore: think an idea through before committing to it | what to explore |
| `/waybill:spec:propose` | OpenSpec propose: scaffold the proposal, spec deltas, design and `tasks.md` | the change to propose |
| `/waybill:spec:apply` | OpenSpec apply: implement `tasks.md` | the change id, e.g. `add-thing` |
| `/waybill:spec:archive` | OpenSpec archive: fold completed deltas into the living spec. Runs unattended: it answers OpenSpec's prompts itself, cancels and reports rather than archive unsynced specs or unfinished work, and commits the move | the change id |

The plugin files the four OpenSpec commands under `/waybill:spec:*`. The waybills for legs 3 to 5
name the bare `/spec:propose`, `/spec:apply` and `/spec:archive`, which only resolve from
`~/.claude/commands/spec/`. Symlink those files at this repository's `commands/spec/` copies, as
described in [the vendored `/spec:*` commands](../../README.md#the-vendored-spec-commands). The
alternative is to rebook those three legs to the `/waybill:spec:*` names.

## The CLI

The `waybill` command, also installed as `wyb`. Both come from `npm link` in a clone of this
repository.

| Command | What it does |
| --- | --- |
| `waybill new` | Prints the off-route brainstorm's waybill and its `/waybill:bay` handoff, and nothing else |
| `waybill bay <branch>` | Creates the branch and its bay, then hands off the next leg |
| `waybill bay --list` | Lists the branches a bay could be cut or reopened for, local or on origin only, and changes nothing |
| `waybill next [<branch>[/<leg>]]` | Where this docket stands, and the waybill for the next leg |
| `waybill status` | Where this docket stands without the waybill, or the whole fleet on the trunk |
| `waybill brief [<branch>]` | Where the next leg's brief goes, and what it should say. Writes no brief itself |
| `waybill fleet` | Every open docket in every repository at or below the working directory |
| `waybill doctor` | Reports every prerequisite the route needs on this machine; exits 1 if any check failed |
| `waybill help` | The route, the words and the verbs on one screen |

| Flag | Applies to | What it does |
| --- | --- | --- |
| `--json` | `next` | Prints the raw resolved state as JSON instead of the waybill |
| `--markdown` | `next`, `bay` | Prints the waybill as markdown, with each handover command in its own fence |
| `--list` | `bay` | Lists candidate branches instead of cutting a bay |
| `--bay-dir <path>` | `bay` | Where bays are created; overrides `WAYBILL_BAY_DIR` and `waybill.baydir` |
| `--depth <n>` | `fleet` | How many directory levels below the working directory to search for repositories, whenever the scan walks rather than narrowing to one repository; the default is 4 |
| `--help` | any | Prints the usage |

`--json` and `--markdown` cannot be combined. `waybill next` exits 0 only when it issued exactly
one waybill. With no docket open, or more than one to choose from, it exits 2.

`waybill fleet` is the one verb besides `help` that answers outside a repository. Inside a checkout
that has a docket open it reports that repository alone; otherwise it walks down to `--depth`
levels, and counts a repository once however many of its bays fall inside the walk.

The walk halts at every repository that has a docket open rather than descending into it — a
checkout vendored inside a project being worked on is that project's business. A checkout with
nothing in flight is treated as a container rather than a project and walked straight through,
including the one you are standing in. That is what lets a projects directory kept under version
control stay transparent: without it, a `~/Projects` that is itself a checkout hides every
repository underneath and the scan finds nothing.

A repository with nothing in flight is left out of the listing and counted in the `scanned` total
on the header line. Where a column is absent altogether rather than showing `–`, tmux or `ps` could
not be read at all.

In a terminal `waybill fleet` stays up and refreshes itself every couple of seconds: `q` leaves it,
`r` refreshes it now, and Ctrl-C leaves it too. Only the rows that changed are rewritten, so the
last frame is still on screen — and still in your scrollback — after you quit. Piped or redirected
it prints one frame and exits instead, with no escape characters, so `waybill fleet | grep` reads
exactly what a terminal shows.

### `waybill brief`

Resolves a docket the way `next` does — the bay you are in, the branch you name, or the one docket
open on the trunk — and answers for that docket's next leg. A `<branch>/<leg>` argument is accepted
and its leg ignored.

| It prints | When | Exit |
| --- | --- | --- |
| `BRIEF FOR: <leg>`, `WRITE TO: <path>`, `GUIDANCE: <text>` | The next leg's booking has a `brief` key | 0 |
| `NOTHING TO BRIEF: <leg> takes no brief` | It does not | 0 |
| `NOTHING TO BRIEF: every leg is complete` | There is no next leg | 0 |
| `waybill: no bay for <branch> — cut one with …` | The branch has no bay | 2 |
| `waybill: no dockets open — …` | Asked on the trunk with nothing open | 2 |
| `waybill: more than one docket open — name one with …` | Asked on the trunk with several open; no menu is printed | 2 |

`<path>` is `<bay>/.waybill/handoff/<leg>.html`, named for the leg that *reads* the brief. The first
time a brief is due, `brief` creates `.waybill/handoff/` with a `.gitignore` holding `*`, so a brief
never shows in `git status`, never counts toward a stamp, and never blocks `git worktree remove`.
No other ignore file is touched. Running it again prints the same lines and leaves a brief already
written alone; `/waybill:brief` is what overwrites one.

### The brief in the markdown waybill

Two things change in `--markdown` output for a leg that takes a brief, and nothing changes for a leg
that does not. Plain output and `--json` never mention a brief.

| Line | Printed when | What a session does with it |
| --- | --- | --- |
| `BRIEF: <leg> <path>` | A waybill with no `RUN:` line, for a docket with a bay, whose next leg takes a brief that has not been written | `/waybill:next` and `/waybill:bay` ask whether to write it, before showing the waybill |
| `RUN: <command> <suffix>` | `next --markdown <branch>/<leg>`, when `<leg>` is next and takes a brief | `/waybill:next` passes the whole suffix to the command as its argument, then runs `/waybill:brief` once the command has finished |

The suffix is one line, its fields joined by ` · `, in this order:

| Field | Present |
| --- | --- |
| `Brief: <path> (read first)`, or `Brief: none written` | always |
| `branch <branch>` | always |
| `bay <path>` | always |
| `ideation <directory>` | when the branch changed exactly one `docs/ideation/*/contract.md` |
| `skipped <leg>[,<leg>…]` | when a leg was skipped |
| `next after this session: <leg>` | when a leg follows |

## Booking keys

Each booking is a markdown file: YAML frontmatter, then the text the waybill prints for that leg.

| Key | Required | Meaning |
| --- | --- | --- |
| `leg` | yes | The leg this booking is for: `bay`, `ideate`, `specify`, `execute`, `archive`, `review` or `cleanup` — or `brainstorm`, the one booking that is not a leg |
| `command` | yes | The carrier command the waybill tells the next session to run |
| `model` | yes | The model for that session, printed as `/model <model>` |
| `effort` | no | The effort level, printed as `/effort <effort>` |
| `handover` | no | `transfer` puts `/clear` first; `through` adds nothing; any other value is printed as it is |
| `argument` | no | What is appended to `command`: `change-id` (the default), `branch` or `none` |
| `stampPath` | no | A path glob; the leg is stamped when a matching file is part of this branch's changes |
| `stampCmd` | no | A shell command; the leg is stamped when it exits 0. Exit `125` means *could not answer* — see below |
| `brief` | no | One line telling the author of this leg's brief what the command needs to know. Its presence is what makes the leg take a brief; an empty value counts as absent |

A booking needs at least one of `stampPath` and `stampCmd`. This is the frontmatter and opening of
the shipped `bookings/ideation-ideate.md`:

```markdown
---
leg: ideate
command: /ideation:ideation
model: opus
effort: high
handover: transfer
stampPath: docs/ideation/*/contract.md
brief: What the brainstorm settled — the decision and its concrete problem, the assumptions, each rejected alternative with its reason, and what is explicitly out.
---
Run the ideation interview, then turn it into the contract — one session, one carrier. Push on
scope, sequencing, and the decisions worth recording as rejected, and keep going until the shape of
the work is settled rather than merely described.
```

### What a `stampCmd` exit code means

A stamp is judged by its exit code alone. Four of them are spoken for:

| Exit | Meaning | What the operator sees |
| --- | --- | --- |
| `0` | Stamped. The leg is done | the leg is ticked |
| `125` | **Could not answer** — the stamp ran and reported that it cannot decide | not done, plus a named warning |
| `127` | The binary the stamp names is not on `PATH` | not done, plus a named warning |
| anything else | Not done, honestly. There is work left | not done, and nothing printed |

`125` is the one to know about when writing your own stamp. It is what a stamp says when the
question was unanswerable rather than answered "no" — a forge CLI that is unauthenticated, pointed
at the wrong host, or offline. `bookings/waybill-review.md` uses it: without it, a 401 would be
indistinguishable from "no request open yet", and the leg would stall forever with nothing on screen
to explain it. The choice of `125` follows GNU `timeout` and `env`, which already use it to mean
*the harness failed, not the thing it was asked about*.

A stamp exiting `125` may print **one line of reason on stdout**, and that line is quoted verbatim
in the warning. Treat a stamp's stdout as user-visible: it reaches the terminal, and from there
transcripts, screenshots and pasted issue reports. Never print a token, a URL carrying one, or the
raw output of an auth-status command. Waybill does not redact and cannot — it cannot tell a reason
from a credential. Only the first line is used, only on `125`, and a stamp that floods stdout is
killed and reported as "could not be executed", so redirect chatty commands to `/dev/null`.

## Environment and git config

Where bays go. The first one that is set wins:

| Precedence | Setting | Example |
| --- | --- | --- |
| 1 | `--bay-dir <path>` on `bay` | `waybill bay feat/thing --bay-dir ../bays` |
| 2 | `WAYBILL_BAY_DIR` | `WAYBILL_BAY_DIR=~/bays waybill bay feat/thing` |
| 3 | `git config waybill.baydir` | `git config waybill.baydir ..` |
| 4 | the default | `.claude/worktrees` inside the main checkout |

A relative path resolves against the main checkout, not the current directory. Each bay is named
`<checkout>-<branch>` inside that directory. Details are in
[Where bays live](../../README.md#where-bays-live).

Where overlay bookings come from. The first one that is set wins:

| Precedence | Setting | Example |
| --- | --- | --- |
| 1 | `WAYBILL_BOOKINGS_DIR` | `WAYBILL_BOOKINGS_DIR=./alt-bookings waybill next` |
| 2 | `git config waybill.bookingsdir` | `git config --global waybill.bookingsdir ~/.config/waybill/bookings` |

With neither set, only the shipped bookings are used. An overlay booking replaces the shipped
booking for its leg whole. Details are in
[An overlay, rather than an edit](../../README.md#an-overlay-rather-than-an-edit).

An overlay booking must name a leg on the route, or `brainstorm`. One naming anything else — a
typo, or a leg id that has since been retired — is an error, and every `/waybill:*` command on that
machine fails the same way until it is fixed. `waybill doctor` is the one command that keeps
running: it degrades the same problem to a warning and names the offending file and leg.

## Prerequisites

Waybill names carriers it doesn't ship. A waybill that points at a command you don't have is a dead
end, so check this table before you ride.

| Carrier namespace | Legs | Needs | Where it comes from |
| --- | --- | --- | --- |
| `ideation` | the off-route brainstorm, 2 ideate | the `ideation` plugin | `/plugin install ideation@tinetti` |
| `spec` | 3 specify, 4 execute, 5 archive | the `openspec` CLI, a per-project `openspec init`, and the bare `/spec:*` commands | `npm i -g @fission-ai/openspec`; `openspec init` writes the `opsx:*` commands into `<project>/.claude/commands/opsx/`; the symlink step above supplies `/spec:*` |
| `waybill` | 1 bay, 7 cleanup | nothing beyond the waybill plugin | `/waybill:bay` and `/waybill:cleanup` ship with it; cleanup uses plain git, so no `gh`, `glab` or auth |
| `waybill` | 6 review | `gh` **or** `glab`, and neither is mandatory | `brew install gh` / `brew install glab`, then `gh auth login` or `glab auth login --hostname <host>`. With neither usable the leg still runs — `/waybill:review` offers the browser — but it cannot be stamped until a request is open, and the counter says which of the two causes it is |

Every one of these can be rebooked. See [Prerequisites](../../README.md#prerequisites) in the
README.
