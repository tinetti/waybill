# Ideation Learnings

Generalizable spec-gap and interview patterns captured from completed
ideation projects. Intake reads this file so recurring gaps inform future
questioning and spec generation. Each entry is dated and cites its
evidence; treat entries as hints, never as a substitute for gate evidence.

## 2026-09-10 — new, bay, and the fleet view

- **Pattern**: A contract whose phases all point at one shared spec file (here, a single
  OpenSpec `tasks.md`) breaks two engine mechanisms at once — the git skip pre-pass cannot
  tell the phases apart, so a cross-session resume falsely marks every phase complete once
  any one phase commits; and a task list has no File Changes table, so every phase gets
  `files: []` and loses same-wave file-overlap serialization.
  **Evidence**: All 6 phases of `new-bay-and-fleet` declared
  `specPath: openspec/changes/new-bay-and-fleet/tasks.md`; `workflows/execute-contract.mjs:558`
  requires that path verbatim in every phase commit body.
  **Spec/interview implication**: Emit per-phase spec files with their own File Changes
  tables, or make the contract record a distinct commit-grep anchor per phase.

## 2026-09-10 — next-from-anywhere

- **Pattern**: Waybill describes its behavior in prose in many places outside `src/`
  (`bookings/*.md` bodies, `commands/*.md`, README, the help card), and specs' File Changes
  tables miss them.
  **Evidence**: Phase 1 notes — the scout found four stale `cd` descriptions
  (`bookings/waybill-bay.md:10`, `commands/bay.md:80`, README:160-163, a cd-fence test)
  outside the spec's File Changes.
  **Spec/interview implication**: Any behavior-changing spec greps those prose surfaces for
  the old behavior and lists every hit in File Changes.

## 2026-09-10 — bang-line-exit-guard

- **Pattern**: A spec that names its release version goes stale, because main releases
  independently and release PRs own versioning in this repo.
  **Evidence**: Phase 1 notes — the spec said 0.4.1, main shipped 0.4.1 (edec6c8) first, and
  the change landed as 0.4.2.
  **Spec/interview implication**: Specs say "the next release PR ships it", never a version
  number.
- **Pattern**: A guard criterion that forbids any diff to a file blocks incidental
  correctness fixes in that file, leaving known-stale text behind.
  **Evidence**: Phase 1 notes — a stale assertion message at `tests/cli.test.js:188` was
  left in place because the contract's GUARD forbade touching the file.
  **Spec/interview implication**: Guards assert the protected behavior (a named test, an
  exit code), not byte-identity of a whole file.

## 2026-12-14 — handover-runs-line

- **Pattern**: Spec File Changes tables list the tests the author expects to change, but miss
  existing tests that pin the changed surface by negation, count, or exact key set, and those
  tests break the moment the change lands.
  **Evidence**: handover-runs-line phase 1: the test at `tests/waybill.test.js:411` asserted
  `/spec:propose` is absent from the output, and the annotation inverted it. waybill-fleet
  phase 3: `tests/fleet-dash-model.test.js:73` pins FleetModel's exact keys. waybill-work-laptop
  phase 3: `tests/help.test.js:256-283` pins the banner by `before.length + 1`.
  **Spec/interview implication**: Before writing File Changes, grep `tests/` for assertions
  on the surface being changed (`includes(... ) === false`, `.length ===`, `deepEqual` of key
  lists, `.at(-1)`) and list every hit as a Modified row.

## 2026-12-14 — help-plugin-form

- **Pattern**: Targets and goldens captured on the developer's machine pick up local
  configuration, and specs underestimate how many suites a machine-dependent binary reaches.
  **Evidence**: help-plugin-form phase 3: `help-target.txt` was captured with the machine's
  bookings overlay (`/mar` on line 16), while the golden renders stock `/waybill:cleanup`.
  waybill-work-laptop phase 5: a real `gh` on PATH reached 6 suites, not the 2 the spec named,
  and `tests/cli.test.js` failed outright on that machine.
  **Spec/interview implication**: Any spec that captures a target or golden states the
  isolated environment it was captured under (`WAYBILL_BOOKINGS_DIR=`,
  `GIT_CONFIG_GLOBAL=/dev/null`, `forgePath`). A spec that adds a probe of an external binary
  greps every suite that resolves a leg against a real repo, not only the obvious ones.

## 2026-12-14 — waybill-work-laptop

- **Pattern**: A new `*.test.js` that is not imported from `tests/index.js` never runs under
  `node --test tests/` (Node 26 resolves the directory to `tests/index.js`), and nothing in
  the suite catches the omission.
  **Evidence**: Phase 4 notes: `tests/doctor.test.js` (added in phase 3) was never registered,
  and the run reported 538 passing tests while skipping the whole doctor suite. Checked
  2026-12-14: still no test asserting that `tests/index.js` covers every `*.test.js`.
  **Spec/interview implication**: Every spec that adds a test file lists `tests/index.js` as
  a Modified row in File Changes.
