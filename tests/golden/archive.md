```text
feat/thing · leg 5 of 7 (archive)
  ✓ bay  ✓ ideate  ✓ specify  ✓ execute
  ▶ archive
```

**NEXT** — paste each block on its own, in order:

```
/model sonnet
```

```
/effort low
```

```
/spec:archive add-thing
```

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
