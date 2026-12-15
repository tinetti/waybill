# The ride-along

Coat off the hook, rookie. You're riding with me today.

One change, start to finish. You've got an idea, call it `feat/thing`. By tonight it will have
crossed seven legs, a handful of sessions and three different carriers. Nobody will lose it,
because the paperwork travels with the freight.

Here's the whole job: read what's on the counter, do the one thing it says, leave your stamp. I
don't remember yesterday. Neither will you. That's the system working.

## On the trunk

We stand on `main`, the trunk. No docket is open here. Nothing has left the yard.

You ask the counter where to start. In a terminal:

```sh
waybill new
```

In a Claude Code session, type `/waybill:new` instead. It shows you the same waybill and then runs
the command it names for you, right there.

## Before the route — Talk it through before you load anything

Here's your first waybill, and it is the one that names no leg at all. Read it top to bottom. It
always comes in the same order: where the docket stands — here, nowhere, because no docket is open
yet — then the NEXT block, then the carrier's instructions.

The NEXT block is the handover. Paste it one line at a time, in order. Claude Code takes a
multi-line paste as one input, and `/model` would swallow the rest as its argument. Ask me how I
know.

The `/clear` on top is there on purpose. The handler starts empty. Then `/ideation:brainstorm`
argues with you until you've got a decision: build it, or don't.

This is not a leg, and that is the whole point. Nothing lands on disk here. A good brainstorm
leaves no papers, only a rookie who knows what they want — and a leg with no papers is a leg the
counter can't stamp, so the route doesn't pretend to own this one. The route starts when you cut a
branch.

That's what the waybill's last block is for. Below the carrier's instructions it prints:

    AFTER THE BRAINSTORM:
      if the answer is to build, open the docket by naming its branch — replace <branch> with
      a name drawn from what was just decided, or paste the line as it stands
    /waybill:bay <branch>

Don't run that line first, rookie. Run it when the conversation lands on "build it", with a branch
name drawn from what you just decided.

> **Plainly:** On `main`, you ran `/clear`, set the model and effort, and ran
> `/ideation:brainstorm` in a fresh Claude Code session. No file or branch was created. The waybill
> also printed the `/waybill:bay <branch>` line that opens the docket once the idea holds.

## Leg 1 · bay — Cut the branch, back up to a bay

The idea survived. Time to cut a branch and give it a bay: its own worktree, so the main checkout
never gets touched. From the trunk, name the branch:

```sh
waybill bay feat/thing
```

Or `/waybill:bay feat/thing` in the session you're already in. Leave the name off the slash
command and it offers you a short list of branches to pick from.

Say you'd jumped the gun and run `git switch -c feat/thing` in the main checkout. The counter
would hand you this for leg 1:

```waybill
feat/thing · leg 1 of 7 (bay)
  ▶ bay

NEXT:
/model haiku
/effort low
/waybill:bay

  Cut the feature branch and its isolated bay, then move into it — every leg after this one happens
  in the new bay. Pass the branch name as the argument (`feat/<short-name>`). In a session, the
  handover it prints ends in `/waybill:next <branch>/<leg>`, which moves the next session into the bay
  after `/clear`; in a terminal, read the `cd` line it prints instead.

  This leg's `stampCmd` never succeeds on purpose, exactly as the cleanup leg's does not: Waybill takes
  the bay's stamp from repository state — `git worktree list` and the configured bay path — never from a
  booking. This one exists to supply the waybill: the command, the model, and this text.
```

No `/clear` this time. The bay leg rides straight through on the session you've got. Cheap leg,
cheap model.

When the bay is cut, the command prints the next leg's handover. In a session it ends in
`/waybill:next feat/thing/ideate`. In a terminal it prints a `cd` line instead. Either way, from
here on you work in the bay.

One thing first, if you're in a session. The handover's first block is `/clear`, and everything you
just talked through — the decision, what you ruled out and why — lives in this conversation and
nowhere else. So above the waybill the counter prints a line like this:

```text
BRIEF: ideate /repo/.claude/worktrees/repo-feat-thing/.waybill/handoff/ideate.html
```

and `/waybill:bay` asks before it shows you anything: *Write the brief for `ideate` before you
/clear?* Say yes. It runs `/waybill:brief feat/thing`, which writes one HTML page to that path from
what was said. Say skip and nothing is written. The waybill comes up either way.

> **Plainly:** Waybill created the branch `feat/thing` and a git worktree for it, by default under
> `.claude/worktrees/` in the main checkout, and printed the handover for leg 2. Because the ideate
> booking has a `brief` key and no brief existed yet, the markdown handover carried a `BRIEF:` line,
> and the session offered to write `.waybill/handoff/ideate.html` in the new bay. Git ignores that
> directory.

## Leg 2 · ideate — The interview, then the contract

New session. `/clear` wipes the handler clean, and a cleared session wakes up back in the main
checkout. That's fine. Paste `/waybill:next feat/thing/ideate` from anywhere and it walks the
session into the bay and runs the leg there. From a terminal, stand in the bay and ask:

```sh
waybill next
```

```waybill
feat/thing · leg 2 of 7 (ideate)
  ✓ bay
  ▶ ideate

NEXT:
/clear
/model opus
/effort high
/ideation:ideation

  Run the ideation interview, then turn it into the contract — one session, one carrier. Push on
  scope, sequencing, and the decisions worth recording as rejected, and keep going until the shape of
  the work is settled rather than merely described.

  The contract is what every later leg is checked against: goals, success criteria, phase breakdown,
  and the decision log of what was considered and rejected. State the criteria as commands that can
  be run, not as adjectives.

  The stamp is the contract itself rather than the interview data behind it, because the contract is
  downstream of that data — a written contract proves the interview happened, and no coverage is lost
  by asking for the stronger paper.
```

If you pasted `/waybill:next feat/thing/ideate`, the carrier doesn't start cold. The session is
handed this, and passes everything after the command to it:

```text
RUN: /ideation:ideation Brief: /repo/.claude/worktrees/repo-feat-thing/.waybill/handoff/ideate.html (read first) · branch feat/thing · bay /repo/.claude/worktrees/repo-feat-thing · next after this session: specify
```

The brief is the brainstorm, written down. The rest is what the counter already knew. Skipped the
brief back at the bay? The line says `Brief: none written` and the interview starts from zero.

The interview asks hard questions about scope. Answer them. The handler who comes after you won't
have heard a word of it. They'll only have what gets written down.

One carrier, one session, straight through to the contract — the interview and the writing-up are
not two jobs. The contract is what every later leg gets checked against. Write the criteria as
commands someone can run. "Nice and fast" isn't a criterion, rookie. It's a wish.

The counter only looks for the contract. The interview data underneath it is real paperwork, but it
can't be the stamp: a contract can't exist without it, so the contract is the stronger paper and
asking for it loses nothing.

Same again on the way out. When `/ideation:ideation` finishes, a session that came in through
`/waybill:next feat/thing/ideate` runs `/waybill:brief feat/thing` by itself — no question this
time, you already said to carry on. The contract is stamped, so the next leg is `specify`, and the
brief it writes is `.waybill/handoff/specify.html`: whatever the interview settled that didn't make
it into the contract. If you only asked where things stand, with a bare `/waybill:next`, you get the
`BRIEF: specify …` line and the same question you got at the bay.

> **Plainly:** In a fresh session inside the worktree, `/ideation:ideation` ran the interview and
> then wrote `docs/ideation/<project>/contract.md`. That file is this leg's stamp. Afterwards
> `/waybill:brief` wrote the brief for `specify`, whose `RUN:` line will name it — along with
> `ideation docs/ideation/<project>` — when the next session pastes `/waybill:next feat/thing/specify`.

## Leg 3 · specify — Scaffold the change

`/clear` again. New handler. Ask the counter where the docket stands:

```sh
waybill next
```

```waybill
feat/thing · leg 3 of 7 (specify)
  ✓ bay  ✓ ideate
  ▶ specify

NEXT:
/clear
/model opus
/effort high
/spec:propose

  Scaffold the change: proposal, spec deltas, design notes, and a tasks list. Write the tasks so each
  one is a checkbox a later session can tick without re-reading the whole proposal, because the
  execute leg reports progress by counting exactly those boxes.
```

A new carrier takes over here. `/spec:propose` is the bare name, and it only resolves if you've
wired up the `/spec:*` commands. The reference says how. Skip that and this leg hands you a command
your session can't find.

Write the tasks as checkboxes. The next leg counts them.

> **Plainly:** In a fresh session, `/spec:propose` ran OpenSpec and wrote
> `openspec/changes/<change>/tasks.md` along with the proposal and spec deltas. That `tasks.md` is
> this leg's stamp.

## Leg 4 · execute — Do the work

`/clear`. The waybill now names the change, `add-thing`, because the carrier needs to know which
one to apply. It also shows how far along you are.

```waybill
feat/thing · leg 4 of 7 (execute)
  ✓ bay  ✓ ideate  ✓ specify
  ▶ execute (1 of 3 tasks)

NEXT:
/clear
/model opus
/effort high
/spec:apply add-thing

  Work the tasks list top to bottom, test first, ticking each box as it lands. A phase is roughly one
  session's context — stop and hand the docket on when the remaining tasks no longer fit, rather than
  running the session dry.
```

This leg can take more than one session. When the context runs thin, stop and hand the docket on.
The next handler asks the counter, sees how many boxes are ticked, and picks it up. Nobody has to brief them.

> **Plainly:** In one or more fresh sessions, `/spec:apply add-thing` implemented the change and
> ticked the boxes in `tasks.md`. The leg is stamped when every box is ticked.

## Leg 5 · archive — File the paperwork

Every box is ticked, so execute is stamped. But the change is still sitting in `openspec/changes/`,
reading like work in flight. Before anybody else looks at it, it goes in the drawer:

```waybill
feat/thing · leg 5 of 7 (archive)
  ✓ bay  ✓ ideate  ✓ specify  ✓ execute
  ▶ archive

NEXT:
/model sonnet
/effort low
/spec:archive add-thing

  Fold the finished change into the living specs and put it away: sync its delta specs into
  `openspec/specs/`, move the change folder under `openspec/changes/archive/`, and commit both, so the
  next leg starts on a clean tree. The carrier runs unattended — it answers OpenSpec's archive prompts
  itself and cancels, with a report, rather than archive anything it could not sync.

  The leg sits before `review`, not after the merge, because the archive belongs with the code it
  describes: the pull request ships the synced specs and the archived change alongside the work, and
  the default branch never carries a shipped change that still reads as in flight. The stamp is a path
  in the branch's own diff, so only a change *this* docket archived counts — one archived on the
  default branch before the docket branched never does.

  If your overlay rebooks `execute` away from OpenSpec, rebook this leg too. A booking is replaced
  whole and Waybill never skips a leg on its own, so with no OpenSpec change to archive the docket
  stays on this leg until something stamps it. See *Swapping a carrier* in the README.
```

No `/clear` for this one; it's a short job. `/spec:archive add-thing` syncs the change's spec
deltas into the living specs under `openspec/specs/`, moves the change under
`openspec/changes/archive/`, and commits both, so the next leg starts on a clean tree. It asks you
nothing. Every question OpenSpec would put to you is answered in advance, and anything that isn't
finished work — a sync it can't apply, a box still unticked — it cancels and reports rather than
guessing.

Why now and not after the merge? The archive belongs with the code it describes. The pull request
carries the synced specs and the archived change alongside the work, so the trunk never holds a
shipped change that still reads as in flight. The stamp is the archived `tasks.md` in this branch's
own diff; a change somebody else archived on the trunk doesn't count for you.

> **Plainly:** `/spec:archive add-thing` synced the change's spec deltas into `openspec/specs/`,
> moved `openspec/changes/add-thing/` under `openspec/changes/archive/`, and committed it. The leg is
> stamped once an archived `tasks.md` is in the branch's diff.

## Leg 6 · review — Somebody else's eyes

The change is archived, so the counter moves on:

```waybill
feat/thing · leg 6 of 7 (review)
  ✓ bay  ✓ ideate  ✓ specify  ✓ execute  ✓ archive
  ▶ review

NEXT:
/model sonnet
/effort low
/waybill:review

  Push the branch and open its pull or merge request, then hand it to a reviewer. Every box in the
  tasks list is ticked and the change is archived, so the work is done; what is left is getting
  somebody else's eyes on it before `cleanup` folds it back in.

  This is the one stock leg whose stamp asks something **outside** the repository. Every other stamp
  reads a file, a branch or a worktree; this one asks the forge whether a request is open for this
  branch, because that is the only place the fact lives. It needs `gh` **or** `glab`, and neither is
  mandatory — the stamp tries `gh` first, falls through to `glab` when `gh` cannot answer, and takes
  whichever one speaks for this repository. That order is "first one that answers", not "first one
  installed": a machine carrying a working `gh` and a `glab` pointed at some other host still stamps
  correctly on a GitHub repository.

  There are three verdicts, and they are worth telling apart:

  - **A request is open.** The leg is stamped and the route moves on to `cleanup`.
  - **A CLI answered, and there is none open.** The leg stays current, silently. That is honest work
    remaining, not a fault, so nothing is printed beside it.
  - **No CLI could answer** — none installed, or one installed that is unauthenticated or pointed at
    the wrong host. The leg stays current *and* says why, under `WARNINGS:`. Without that line a 401
    would read exactly like "no request yet" and the docket would sit here forever with nothing on
    screen to explain it.

  A draft request counts as open. A draft *is* an open request, filtering them out would need a
  second parse, and the operator who opened a draft knows they did.

  `/waybill:review` is the carrier Waybill ships, and it is deliberately the modest one: it reports
  what git and the forge CLIs can see, pushes the branch, opens the request, and stops. It never
  reviews, approves or merges — reviewing is a human's or a reviewer's job, and merging is what
  `cleanup` verifies has already happened.

  If your machine has its own review skill, rebook this leg rather than editing this file: point
  `waybill.bookingsdir` at a directory of your own and drop a booking for `review` into it. A booking
  is replaced whole, stamp included, so an overlay is free to ask the forge a different question — or
  no question at all. See *Swapping a carrier* in the README.
```

Note the position: `review`, not `cleanup`. The work is finished and the branch still has nobody
on it. This is the one leg whose stamp isn't on the freight — the counter can't see it by looking at
the repo, because "has anybody been asked to look at this?" isn't written anywhere in the repo. It
has to ask the forge, through `gh` or `glab`, whichever one can answer for this remote.

`/waybill:review` reports what git and the forge can see, pushes the branch, and opens the request.
It stops there. It doesn't review, doesn't approve, and doesn't merge — that's somebody else's
signature, and merging is the next leg's business.

If neither CLI is installed, or one is installed and can't speak for this host, the counter says so
under `WARNINGS:` rather than sitting there looking like there's no request yet. Those two are not
the same fact, and a leg that can't tell them apart stalls forever without saying why. Open the
request in the browser instead and the leg stamps on the next `waybill next` all the same.

> **Plainly:** `/waybill:review` pushed `feat/thing` and opened a pull request for it. The leg is
> stamped once a request is open for the branch, whoever opened it and however.

## Leg 7 · cleanup — Back to the trunk

The request is open, so the counter moves on to the last leg:

```waybill
feat/thing · leg 7 of 7 (cleanup)
  ✓ bay  ✓ ideate  ✓ specify  ✓ execute  ✓ archive  ✓ review
  ▶ cleanup

NEXT:
/model sonnet
/effort low
/waybill:cleanup feat/thing

  Fold the branch back into the default branch and take its bay with it. Read the whole change one
  last time first: the three-dot diff between the default branch and this one is exactly what is
  about to land, and this is the last moment where reading it is cheap.

  The diff is named rather than spelled out: this body is rendered verbatim, so a literal
  `git diff <default>...<branch>` would reach you with both placeholders still in it.

  This leg's `stampCmd` never succeeds on purpose, exactly as the bay leg's does not: Waybill takes
  cleanup's stamp from repository state — the branch merged into the default branch, and no bay left
  at the configured path — never from a booking. This one exists to supply the waybill: the command,
  the model, and this text.

  `/waybill:cleanup` is the carrier Waybill ships, and it is deliberately the modest one: it assumes
  the pull or merge request is already merged on the forge — by a reviewer, or by CI — verifies that
  with plain git, and then retires the bay and the branch. It never merges anything itself and never
  calls `gh` or `glab`, so it needs no auth and behaves the same on any remote. If the branch is not
  merged yet it stops and says so rather than deleting work.

  If you want a carrier that merges the request for you as well, rebook this leg rather than editing
  this file: point `waybill.bookingsdir` at a directory of your own and drop a booking for `cleanup`
  into it. `examples/mar-cleanup.md` is a worked one. See *Swapping a carrier* in the README.
```

Open the pull request the way you always do and let someone merge it. Then run the NEXT block. No
`/clear` for this one. `/waybill:cleanup feat/thing` checks with plain git that the branch
really is merged. Then it retires the bay and the branch. If it's not merged, it stops and tells
you. It never merges anything itself.

> **Plainly:** `/waybill:cleanup feat/thing` confirmed that `feat/thing` was merged into the
> default branch, then removed its worktree and deleted the branch.

## End of the line

That's the route, rookie. Seven legs, every one stamped — six on the repo itself and one on the
forge — and not one of us had to remember a thing.

When a word on a waybill stops you cold, it's on [the clipboard](02-glossary.md). When you need a
flag, a key or a prerequisite, look in [the reference](03-reference.md).
