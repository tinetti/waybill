# Changelog

Release notes for the next release, written as they land. Versions are not named here: `main`
releases independently and the release PR owns the version number, so this file's top section is
whatever has not shipped yet.

## Unreleased

### BREAKING: an archive leg between execute and review, which overlays must rebook too

The route is now seven legs — `bay`, `ideate`, `specify`, `execute`, `archive`, `review`,
`cleanup`. The new `archive` leg runs `/spec:archive` (sonnet, low effort, no `/clear`) once every
task is ticked: it syncs the change's delta specs into `openspec/specs/`, moves the change under
`openspec/changes/archive/` and commits both, so the pull request ships the archive with the code
and the trunk no longer collects shipped changes that still read as active. `/spec:archive` now
runs unattended — it answers OpenSpec's archive prompts itself, cancels and reports rather than
archive unsynced specs or unfinished work, and leaves a clean tree. The leg is stamped by an
archived `tasks.md` in the branch's own diff, so a change archived on the trunk never counts. Review
is now leg 6 and cleanup leg 7; dockets already past execute land on `archive` after upgrading.

An overlay that rebooks `execute` away from OpenSpec must also rebook `archive`. Waybill never skips
a leg on its own, so without an archive booking of yours such a docket stops at the archive leg and
stays there.

An execute stamp that reads only the active `openspec/changes/*/` directories must also accept an
archived change, or it un-stamps the moment the archive leg moves the change and the docket falls
back to execute. `examples/superpowers-execute.md` now does this: its `stampCmd` is replaced by
`stampPath: openspec/changes/**/tasks.md`, the same stamp the shipped execute booking uses. Copies
of the old example in an overlay need the same change.

### `/waybill:bay` offers branches only origin has, and checks them out from origin

`waybill bay --list` now lists every branch origin has that this clone has no local branch for,
marked `remote`, after the local branches without a bay and before those with one. Origin is read
as last fetched; the list still fetches nothing. `waybill bay <branch>` on such a branch fetches,
then creates it from `origin/<branch>` with tracking set, instead of cutting a new branch of the
same name from the trunk and leaving the pushed commits behind. A branch origin does not have is
still cut from the trunk, untracked.

### The help page speaks the `/waybill:` forms, and its route has column headers

`/waybill:help` now names every verb as the slash command you type in a session: FROM ZERO is four
steps (`/waybill:new`, `/waybill:bay`, `/waybill:next`, then paste what it prints), with no `cd` step
now that `/waybill:bay` moves you in, and COMMANDS lists the six `/waybill:` commands. ROUTE opens
with a `#  LEG  CARRIER  STAMP` header that stays aligned even when the bookings cannot be read.

### `/waybill:bay` now moves the session into the bay

After cutting or finding a bay, `/waybill:bay` moves the session into it with `EnterWorktree`, the
same way `/waybill:next <branch>/<leg>` does: `bay --markdown` prints an `ENTER BAY: <path>` line
between its heading and the waybill. It still runs no leg and still stops after the waybill. No line
is printed from inside the bay, or when the docket's next leg is cleanup.

### BREAKING: a machine-local bookings overlay binding a retired leg id stops every command

The route is now six legs — `bay`, `ideate`, `specify`, `execute`, `review`, `cleanup` — and
`refine`, `contract` and `specs` are no longer leg ids. `ideate` now means the ideation interview
and its contract; the brainstorm that used to be leg 1 is off the route entirely and runs from
`/waybill:new`.

A booking is rejected at load time when it names a leg that does not exist, so an overlay file
still carrying `leg: refine`, `leg: contract` or `leg: specs` makes **every** `/waybill:*` command,
and every `waybill` verb but `doctor`, fail identically on that machine, from the first invocation
after the upgrade. Nothing in this repository's tests can catch it: the overlay lives on your
machine, not in the repo.

`ideate` is the quiet one. It is still a leg id, so an overlay binding it still loads — but it no
longer means the brainstorm, and an overlay written to rebook that carrier now rebooks the
interview-and-contract leg instead, with no error and no warning to discover. Move such a file to
`leg: brainstorm`, the off-route id the brainstorm carries now.

**`waybill doctor` is the one command that still runs.** It degrades the same failure to a warning
rather than dying with it, and names the offending file and the leg it binds. Run it first; it
tells you exactly which file to edit.

The overlay is wherever you pointed it, and there are only two ways to point:

- `WAYBILL_BOOKINGS_DIR` in the environment
- `git config waybill.bookingsdir` — typically `~/.waybill/bookings` or
  `~/.config/waybill/bookings` set with `--global`

An absolute setting is one directory for every repository. A **relative** one — `.waybill/bookings`
is the common spelling — resolves against the checkout you are standing in, so each bay has its own
copy and each has to be fixed separately.

Edit the `leg:` line in each offending file to a surviving id, or delete the file to fall back to
the shipped booking. The next release PR ships this change.
