---
description: "Waybill — cut the branch and its bay, then hand off the next leg"
argument-hint: "[branch — the branch to cut a bay for, e.g. feat/thing; omit it to pick from a list]"
allowed-tools: Bash(node:*), Bash(test:*), Bash(echo:*), AskUserQuestion, EnterWorktree, Skill, SlashCommand
---

<!--
No `model:` or `effort:` frontmatter on purpose. The waybill below names the model and effort for the
*next* session; declaring one here would silently override the booking's choice with this session's.

`AskUserQuestion` and `EnterWorktree` are on the `allowed-tools` line for the reason `next.md`
gives: the list is restrictive, so a tool left off it is unavailable rather than merely
unmentioned — the branch menu below would never appear, and an `ENTER BAY:` line would be printed
and silently ignored. The second invocation the menu leads to is `node`, which the line already
permits.

`Skill` and `SlashCommand` are there for the brief: a "yes" to the `BRIEF:` prompt below invokes
`/waybill:brief`, and undeclared, that "yes" would do nothing — silently, on the one handoff where
the conversation about to be cleared is the brainstorm itself. Both, as in `next.md`, because either
may be how this host resolves a slash command. They make running a leg from here possible, so the
Task below is what forbids it: `/waybill:brief` is the only command this file invokes.
-->

# Waybill: bay

<!--
The branch name is interpolated into the command rather than handed to the model to run, which is
what keeps the output below verbatim rather than paraphrased. Two things make that safe enough to
choose deliberately: the argument is quoted, and `allowed-tools` pre-approves only `node`, so
anything that broke out of the quoting would no longer match and would stop for approval. The CLI
then rejects the name outright with `git check-ref-format --branch` before a single git call
mutates anything.

An empty argument is routed to `bay --list` instead, which changes nothing and prints a
`SELECT A BRANCH:` menu for the Task below to offer. It is routed here, in the shell, rather than
by teaching the CLI that `bay ""` means "list": a bare `waybill bay` typed in a terminal is still a
usage error, and should stay one — the menu is only useful where there is a session to ask with.
Only that empty-argument path echoes `ASK WHICH BRANCH` after the list, so an explicit
`/waybill:bay --list` (which reaches `bay --markdown --list`) prints the same list unmarked, and the
Task shows it rather than asking.

No `:-.` fallback on `CLAUDE_PLUGIN_ROOT`, for the same reason as `next`: falling back to the
operator's cwd points the command at `./src/cli.js` in *their* repository, where it does not exist.

`2>&1 || echo "waybill: exited $?"` on both `node` calls, for the same reason as `next`: Claude Code
discards a command file whose `!` line exits non-zero, and every `bay` error — an invalid branch
name, a `--list` outside a repository — exits 2 on stderr. Folded in here, the error reaches the
session and the Task below still renders. `bay --list` exits 0 even with nothing to list, so a
branch menu never carries the marker.
-->

!`if [ -f "${CLAUDE_PLUGIN_ROOT}/src/cli.js" ]; then if [ -z "$ARGUMENTS" ]; then { node "${CLAUDE_PLUGIN_ROOT}/src/cli.js" bay --list && echo "ASK WHICH BRANCH"; } 2>&1 || echo "waybill: exited $?"; else node "${CLAUDE_PLUGIN_ROOT}/src/cli.js" bay --markdown "$ARGUMENTS" 2>&1 || echo "waybill: exited $?"; fi; else echo "waybill: CLAUDE_PLUGIN_ROOT is unset or does not point at the Waybill plugin directory — cannot locate src/cli.js"; fi`

## Task

Show the block above to me **verbatim** — same lines, same order, same glyphs. Do not summarise it,
re-word it, re-order it, or add commentary of your own. It is already the whole answer; the two
things you do besides showing it are the brief prompt before it and the move after it, below.

It is markdown, with each command in a fence of its own so that each gets its own copy button: show
it as markdown, and do not wrap it in a further fence.

One exception is keyed on an exact string at the start of a line, never on your reading of the
situation. **`ENTER BAY: <path>`** — after showing the block, call `EnterWorktree` with that `path`,
exactly as printed. It moves this session into the bay I just cut or found. If the call fails or I
deny it, say why in one line, show the block verbatim, and stop; there is no `cd` to relay, because
the waybill's own `/waybill:next <branch>/<leg>` line still moves the next session into the bay. No
`ENTER BAY:` line means I am already standing in the bay, or its next leg is cleanup and is about to
remove it: move nowhere.

Do not run the waybill's last line, `/waybill:next <branch>/<leg>`, here and do not offer to — it
is the next session's first command, not this one's last. Entering the bay is not running a leg,
and neither is writing its brief: `/waybill:brief` is the one command you may invoke here.

Then stop. Running the commands the waybill lists is the next session's job, not this one's: the
first block is `/clear` when the next leg wants a fresh session, and acting on any of them here
would spend the context the waybill is trying to hand over. The one thing that comes *before* the
block is the brief prompt, below — and it is the CLI that decides when there is one, by printing a
`BRIEF:` line.

If the block ends with a line `waybill: exited N`, the CLI stopped without cutting a bay or issuing
a waybill, and that line only records its exit code. Relay the error verbatim, as shown, and stop —
do not run a command, and do not improvise the leg.

If the block reports `IGNORED BY GIT`, mention that those papers will not survive a commit, and
leave editing `.gitignore` to me.

### When the next leg is owed a brief: `BRIEF:`

Keyed on an exact string at the start of a line, like every exception here.

**`BRIEF: <leg> <path>`** — the next leg takes a brief, and none has been written for it yet. Right
after a bay is cut this is the usual case: the next leg starts after a `/clear`, and whatever this
conversation settled exists nowhere else.

**Before showing the block**, ask me with `AskUserQuestion`: "Write the brief for `<leg>` before you
/clear?", with two options — `Yes — write it now (Recommended)` and `Skip`. Before, not after: once
the waybill is on screen the instruction is to stop.

- **Yes** — invoke `/waybill:brief <branch>` through `Skill` (or `SlashCommand`) and follow it, with
  the branch this bay was cut for. Do not write the file yourself, and do not use the `<path>` from
  the line — the command asks the CLI again and writes where it says.
- **Skip** — write nothing.

Either way, then show the block verbatim, on the terms at the top of this Task, and stop.

Ask when the line is present, and **never otherwise**. Whether a brief is due is the CLI's answer,
not yours: do not offer one because the conversation seems worth keeping, and do not skip the
question because it seems thin.

### When I named no branch

The exception to all of the above is keyed on an exact string, not on your reading of the situation.
If the block's last line is the literal `ASK WHICH BRANCH`, it is not a waybill: I ran
`/waybill:bay` without a branch, nothing has been created, and there is no context to protect yet.
Do not show that block; ask instead, in these three steps, from the list above that line — it
contains `SELECT A BRANCH:` or begins `no branches besides`.

Without that line, a `SELECT A BRANCH:` list or a `no branches besides` answer is one I asked for
with `--list`: show it verbatim, ask nothing, and stop.

**1. Ask me which branch.**

- **`SELECT A BRANCH:`** — call `AskUserQuestion` with one question, "Which branch should get a
  bay?", and one option per listed branch, **in the order listed** and at most the first four. The
  label is the branch name exactly as printed. The description is `no bay yet — cuts one` for a row
  marked `no bay`, `new branch — cuts it and its bay` for a row marked `new`,
  `on origin only — checks it out and cuts its bay` for a row marked `remote`, and
  `bay exists — prints its waybill` for a row marked `bay at …`. If the **first** row carries a
  reason after its status (`· tmux window "…"`, `· shell history`, and so on), append
  ` (Recommended)` to that one label, and only that one: the reason is the CLI saying why it ranked
  that row first. The question always has an automatic "Other", which is how I type a branch that
  is not listed.
- **Only one branch listed** — `AskUserQuestion` needs at least two options, so add a second one
  after it: label `A different branch`, description `type a new branch name`. If I pick it, ask me
  for the name in plain text.
- **`no branches besides …`** — there is nothing to offer. Ask me in plain text for the name of the
  branch to cut, and do not suggest one of your own.

Do not invent a branch, and do not pick one for me from whatever we were last working on.

**2. Run `bay` for the branch I chose**, with the same `node` path the block above ran:

```
node "${CLAUDE_PLUGIN_ROOT}/src/cli.js" bay --markdown '<branch>'
```

Strip any ` (Recommended)` suffix first — it is a label, not part of the name. Wrap the name in
single quotes exactly as shown. If the name I gave contains a single quote itself, do not try to
escape it: say it cannot be used as given and ask me again. Not `waybill bay <branch>`: that line is
printed for *me*, and assumes a `waybill` on my PATH that a plugin install never puts there.

**3. Show me that second block**, on exactly the terms at the top of this Task — **verbatim**, any
`ENTER BAY:` line acted on, its `/waybill:next` line left for me, and then stop. A `BRIEF:` line in
it is handled as above: the prompt first, then the block, then the move. If it fails instead, show
its error verbatim and stop; do not retry with a different name unless I give you one.
