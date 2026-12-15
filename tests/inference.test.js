import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { BOOKABLE_IDS, LEGS } from '../src/legs.js';
import { resolveLeg } from '../src/inference.js';
import { executeProgress } from '../src/progress.js';
import { BUILTIN_BOOKINGS, loadBookings } from '../src/bookings.js';
import { renderWaybill } from '../src/waybill.js';
import {
  addSubmodule,
  addWorktree,
  cleanupAll,
  commitPapers,
  createRepo,
  forgePath,
  git,
  pathWithout,
  stubBin,
  tempRoot,
  withPath,
  writeFile,
} from './helpers/repo-fixture.js';
import { bayFixture } from './fixtures/bay.js';
import { ideateFixture } from './fixtures/ideate.js';
import { specifyFixture } from './fixtures/specify.js';
import { CHANGE_ID, executeFixture } from './fixtures/execute.js';
import { archiveFixture } from './fixtures/archive.js';
import { ARCHIVED_CHANGE, reviewFixture } from './fixtures/review.js';
import { cleanupFixture } from './fixtures/cleanup.js';

after(cleanupAll);

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const KNOWN_LEGS = LEGS.map((leg) => leg.id);

/**
 * A `PATH` with the real openspec CLI and both forge CLIs removed, so inference is judged on
 * repository state alone — plus a stub `gh` answering for the review leg, whose stamp asks the
 * forge rather than the repository. Without the stub, whether a leg resolves would depend on
 * whether the developer has `gh` installed. See {@link forgePath}.
 *
 * @param {'none'|'open'} [answer]
 * @returns {string}
 */
const absent = (answer) => forgePath(answer);

/**
 * @param {string} dir
 * @param {Map<string, import('../src/bookings.js').Booking>} [bookings]
 * @param {'none'|'open'} [answer] whether the stub forge reports a request already open
 */
const resolve = (dir, bookings, answer) => withPath(absent(answer), () => resolveLeg(dir, bookings));

/**
 * @param {Record<string,string>} files basename → contents
 * @returns {Map<string, import('../src/bookings.js').Booking>}
 */
function bookingMap(files) {
  const dir = path.join(tempRoot(), 'bookings');
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, contents] of Object.entries(files)) writeFile(path.join(dir, name), contents);
  return loadBookings(dir, { knownLegs: BOOKABLE_IDS });
}

/**
 * The shipped bookings with some of them replaced — the arrangement an overlay produces, and the
 * one a `stampCmd` test needs: the walk defers a costly stamp behind an open leg, so a leg left
 * unbooked ahead of the one under test would keep its stamp from ever running.
 *
 * @param {Record<string,string>} files basename → contents
 * @returns {Map<string, import('../src/bookings.js').Booking>}
 */
function bookingsWith(files) {
  const base = loadBookings(BUILTIN_BOOKINGS, { knownLegs: BOOKABLE_IDS });
  for (const [leg, booking] of bookingMap(files)) base.set(leg, booking);
  return base;
}

describe('LEGS', () => {
  // The route's ids are pinned in `tests/legs.test.js`, which owns the leg model outright. Pinning
  // them here as well would make a rename fail twice and say nothing the first failure did not.

  it('has one fixture per leg, plus the two off-route states, and no strays', () => {
    // Criterion 1 counts this directory. Two deliberate exceptions, for the same reason: the states
    // they cover are not legs. `no-docket.js` is standing on the base branch, and `brainstorm.js`
    // is the off-route conversation that happens before the route starts.
    assert.equal(fs.readdirSync(FIXTURES).length, LEGS.length + 2);
  });
});

describe('the shipped bookings', () => {
  const bookings = loadBookings(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bookings'),
    { knownLegs: BOOKABLE_IDS },
  );

  it('binds a waybill to every leg, and to the off-route brainstorm — the loop is closed', () => {
    // `bay` and `cleanup` are wrapper-owned for *stamping* and booking-bound for their
    // waybills: `owner` in LEGS says who supplies the stamp, not who supplies the command and
    // the prose. Compared against `BOOKABLE_IDS` rather than the route, because the shipped set
    // legitimately holds one booking more than there are legs.
    assert.deepEqual([...bookings.keys()].sort(), [...BOOKABLE_IDS].sort());
  });

  it('names a model and an effort on every booking, so no leg can leave one unsourced', () => {
    for (const booking of bookings.values()) {
      assert.ok(booking.model, `${booking.path} has no model`);
      assert.ok(booking.effort, `${booking.path} has no effort`);
    }
  });

  it('enters the ideate leg on a transfer, because the interview wants a session of its own', () => {
    // `handover` describes how to *enter* a leg. The interview and the contract it produces are
    // one long session's work, so the leg is entered fresh rather than carried into off the back
    // of the bay leg.
    assert.equal(bookings.get('ideate').handover, 'transfer');
  });

  it('keeps the brainstorm bookable without putting it on the route', () => {
    // The whole off-route mechanism: the loader accepts the binding because `BOOKABLE_IDS` names
    // it, and nothing else does — so it never appears in a tick strip or a `leg N of M`.
    assert.equal(bookings.get('brainstorm').command, '/ideation:brainstorm');
    assert.equal(LEGS.some((leg) => leg.id === 'brainstorm'), false);
  });
});

describe('resolveLeg', () => {
  // The third column is what the stub forge is told to answer. `review` and `cleanup` share a
  // fixture — they are identical on disk — so it is the forge, not a file, that separates them.
  /** @type {[string, (branch?: string) => import('./helpers/repo-fixture.js').LegFixture, ('none'|'open')?][]} */
  const cases = [
    ['bay', bayFixture],
    ['ideate', ideateFixture],
    ['specify', specifyFixture],
    ['execute', executeFixture],
    ['archive', archiveFixture],
    ['review', reviewFixture],
    ['cleanup', cleanupFixture, 'open'],
  ];

  for (const [id, build, answer] of cases) {
    it(`resolves the ${id} fixture to the ${id} leg`, () => {
      const fixture = build();
      const result = resolve(fixture.dir, undefined, answer);

      assert.equal(result.leg, id);
      assert.equal(result.index, KNOWN_LEGS.indexOf(id) + 1);
      assert.deepEqual(result.completed, KNOWN_LEGS.slice(0, KNOWN_LEGS.indexOf(id)));
      assert.deepEqual(result.skipped, []);
      assert.deepEqual(result.warnings, []);
      assert.equal(result.branch, fixture.branch);
    });
  }

  it('carries the booking for the current leg', () => {
    const result = resolve(specifyFixture().dir);
    assert.equal(result.booking.command, '/spec:propose');
    assert.match(result.booking.path, /openspec-specify\.md$/);
  });

  it('carries the booking for a wrapper-owned leg too, since the waybill is not the stamp', () => {
    const result = resolve(bayFixture().dir);
    assert.equal(result.booking.command, '/waybill:bay');
    assert.match(result.booking.path, /waybill-bay\.md$/);
  });

  it('carries the booking for the terminal leg too, so the loop closes on a waybill', () => {
    const result = resolve(cleanupFixture().dir, undefined, 'open');
    assert.equal(result.leg, 'cleanup');
    assert.match(result.booking.path, /waybill-cleanup\.md$/);
  });

  it('carries the booking for the review leg, whose stamp is the booking\'s own', () => {
    // `review` is booking-owned for its *stamp* as well as its waybill — the one stock leg that
    // is, which is what lets an overlay replace the forge probe along with the carrier.
    const result = resolve(reviewFixture().dir);
    assert.equal(result.leg, 'review');
    assert.match(result.booking.path, /waybill-review\.md$/);
  });

  it('stops at review, not cleanup, when the forge has no request open for the branch', () => {
    // The whole point of the leg: the work is finished and nobody has seen it yet.
    assert.equal(resolve(reviewFixture().dir).leg, 'review');
    assert.equal(resolve(reviewFixture().dir, undefined, 'open').leg, 'cleanup');
  });

  it('says why when no forge CLI can answer, rather than stalling at review in silence', () => {
    const result = withPath(pathWithout('openspec', 'gh', 'glab'), () => resolveLeg(reviewFixture().dir));

    assert.equal(result.leg, 'review');
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0], /waybill-review\.md: /);
    assert.match(result.warnings[0], /no forge CLI/);
  });

  it('leaves the forge alone while an earlier leg is still open', () => {
    // The counterpart to the test above, and the reason the walk defers `stampCmd` legs. The
    // review stamp is the route's only subprocess, and the walk runs every leg to find the holes
    // behind the current one — so without deferral a machine carrying neither CLI prints that
    // same warning under every command at every leg, where it is not yet actionable.
    const result = withPath(pathWithout('openspec', 'gh', 'glab'), () => resolveLeg(ideateFixture().dir));

    assert.equal(result.leg, 'ideate');
    assert.deepEqual(result.warnings, []);
  });

  it('leaves booking undefined for a leg no booking is bound to', () => {
    // Every shipped leg is bound now, so the unbound render path is reachable only by an operator
    // who removed a booking — which is exactly the case worth keeping covered.
    assert.equal(resolve(cleanupFixture().dir, bookingMap({})).booking, undefined);
  });

  it('reports execute progress from the tasks list, and only on the execute leg', () => {
    assert.deepEqual(resolve(executeFixture().dir).progress, {
      done: 1,
      total: 3,
      source: 'tasks-md',
      changeId: CHANGE_ID,
    });
    assert.equal(resolve(specifyFixture().dir).progress, undefined);
  });

  it('names the change id once one has been scaffolded', () => {
    assert.equal(resolve(executeFixture().dir).changeId, CHANGE_ID);
    assert.equal(resolve(specifyFixture().dir).changeId, null);
  });

  it('adopts the CLI change id when the filesystem walk found none', () => {
    // The one case where the two sources disagree: `discoverChangeId` skips `archive` while the
    // specs stamp's `openspec/changes/**/tasks.md` still matches it, so the leg is `execute`
    // with no id from disk. Phase 3 interpolates this id into the waybill command. The change is the
    // branch's own through its proposal alone, which the walk cannot see and the CLI can.
    const { dir } = specifyFixture();
    writeFile(path.join(dir, 'openspec', 'changes', 'archive', '2026-01-01-old', 'tasks.md'), '- [x] a\n');
    writeFile(path.join(dir, 'openspec', 'changes', CHANGE_ID, 'proposal.md'), '# Proposal\n');

    const listing = JSON.stringify({
      changes: [{ name: CHANGE_ID, completedTasks: 4, totalTasks: 9 }],
      root: { path: '.', source: 'x' },
    });
    const stub = stubBin(
      'openspec',
      ['if [ "$1" = "--version" ]; then echo "1.9.0"; exit 0; fi', `echo '${listing}'`].join('\n'),
    );

    const result = withPath(`${stub}:${absent()}`, () => resolveLeg(dir));
    assert.equal(result.leg, 'execute');
    assert.equal(result.progress.changeId, CHANGE_ID);
    assert.equal(result.changeId, CHANGE_ID);
  });

  it('never names the current leg as skipped, even with later legs complete', () => {
    const { dir } = bayFixture();
    writeFile(path.join(dir, 'docs', 'ideation', 'thing', 'contract.md'), '# Contract\n');

    const result = resolve(dir);
    assert.equal(result.leg, 'bay');
    assert.deepEqual(result.completed, ['ideate']);
    assert.deepEqual(result.skipped, []);
  });

  it('names the hole a leg done by hand out of order leaves behind', () => {
    const { dir } = bayFixture();
    writeFile(path.join(dir, 'openspec', 'changes', CHANGE_ID, 'tasks.md'), '- [ ] a\n');

    const result = resolve(dir);
    assert.equal(result.leg, 'bay');
    assert.deepEqual(result.completed, ['specify']);
    assert.deepEqual(result.skipped, ['ideate']);
  });

  it('falls off the end of the walk when every leg passes', () => {
    const repo = createRepo({ remote: true, originHead: true });

    // Registered off the `gwt` path on purpose: `bayIsDone` sees a linked worktree while
    // `cleanupIsDone` sees nothing at the convention path, which is the one arrangement in which
    // every leg can be complete at once (both stamps are convention-keyed by design).
    const elsewhere = path.join(tempRoot(), 'off-convention');
    git(repo, ['worktree', 'add', '--no-track', '-b', 'feat/thing', elsewhere]);

    // Left uncommitted, deliberately: committing these onto `feat/thing` would move its ref past
    // `main`, and `isMerged` would then read false. Leaving them as untracked files in the bay's
    // working tree keeps the branch ref identical to base (trivially merged) while still landing
    // in `changedPaths`' untracked-file half — the one way a fully "landed" docket can still carry
    // a diff worth stamping.
    writeFile(path.join(elsewhere, 'docs', 'ideation', 'thing', 'contract.md'), '# Contract\n');
    writeFile(path.join(elsewhere, 'openspec', 'changes', CHANGE_ID, 'tasks.md'), '- [x] a\n- [x] b\n');

    // Every task ticked but the change still active is the archive leg, not the end of the walk.
    assert.equal(resolve(elsewhere, undefined, 'open').leg, 'archive');

    // Archived on the branch — moved, exactly as the archive leg's carrier does — and every leg passes.
    const archived = path.join(elsewhere, 'openspec', 'changes', 'archive', ARCHIVED_CHANGE);
    fs.mkdirSync(path.dirname(archived), { recursive: true });
    fs.renameSync(path.join(elsewhere, 'openspec', 'changes', CHANGE_ID), archived);

    const result = resolve(elsewhere, undefined, 'open');
    assert.equal(result.leg, null);
    assert.equal(result.index, LEGS.length);
    assert.deepEqual(result.completed, KNOWN_LEGS);
    assert.deepEqual(result.skipped, []);
    assert.equal(result.booking, undefined);
    assert.equal(result.progress, undefined);
    assert.deepEqual(result.warnings, []);

    // `index` alone cannot tell this state from a current `cleanup` leg; `leg` is the discriminator.
    assert.equal(resolve(cleanupFixture().dir, undefined, 'open').index, result.index);
  });

  it('resolves against the superproject when called from inside a submodule', () => {
    const fixture = specifyFixture();
    const sub = addSubmodule(fixture.dir, createRepo({ name: 'child' }));

    const result = resolve(sub);
    assert.equal(result.leg, 'specify');
    assert.equal(result.branch, fixture.branch);
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0], /submodule/);
    assert.equal(result.warnings[0].includes(fixture.dir), true);
  });

  it('does not mark a leg skipped when nothing after it is complete', () => {
    assert.deepEqual(resolve(ideateFixture().dir).skipped, []);
  });

  it('degrades a stamp that cannot run to a warning rather than a throw', () => {
    // Overlaid on the shipped set rather than standing alone: `specify` has to be the leg in hand
    // for its stamp to be run at all, and an unbooked leg ahead of it would defer the stamp instead.
    const bookings = bookingsWith({
      'broken-specify.md': [
        '---',
        'leg: specify',
        'command: /spec:propose',
        'model: placeholder',
        'stampCmd: waybill-no-such-binary-xyz',
        '---',
        '',
      ].join('\n'),
    });

    const result = resolve(specifyFixture().dir, bookings);
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0], /broken-specify\.md/);
    assert.match(result.warnings[0], /waybill-no-such-binary-xyz/);
    assert.equal(result.completed.includes('specify'), false);
  });

  it('judges a booking-owned leg by its stamp alone, with nothing in the walk keyed to its id', () => {
    // No `stampPath` and no leg named in `legIsDone`, so the only thing that can be deciding is the
    // generic fallthrough. Only `ideate` is booked; every leg after it is not done for want of one,
    // and `bay` ahead of it is wrapper-stamped, so it does not need one.
    const booked = (stampCmd) =>
      bookingMap({
        'ideate.md': [
          '---',
          'leg: ideate',
          'command: /spec:explore',
          'model: placeholder',
          `stampCmd: ${stampCmd}`,
          '---',
          '',
        ].join('\n'),
      });

    const open = resolve(ideateFixture().dir, booked('exit 1'));
    assert.equal(open.leg, 'ideate');
    assert.deepEqual(open.completed, ['bay']);

    const stamped = resolve(ideateFixture().dir, booked('exit 0'));
    assert.equal(stamped.leg, 'specify');
    assert.deepEqual(stamped.completed, ['bay', 'ideate']);
  });

  it('never throws outside a git repository', () => {
    const result = resolve(tempRoot());
    assert.equal(result.leg, 'bay');
    assert.equal(result.branch, null);
    assert.match(result.warnings[0], /not a git repository/);
  });

  it('never throws on a detached HEAD', () => {
    const repo = createRepo({ remote: true, originHead: true });
    git(repo, ['checkout', '--detach', 'HEAD']);
    const result = resolve(repo);
    assert.equal(result.branch, null);
    assert.equal(result.leg, 'bay');
  });

  it('never throws in a repository with no commits', () => {
    assert.equal(resolve(createRepo({ commit: false })).leg, 'bay');
  });

  describe('docketOpen', () => {
    it('is false on the base branch', () => {
      const repo = createRepo({ remote: true, originHead: true });
      assert.equal(resolveLeg(repo).docketOpen, false);
    });

    it('is true in a bay on a feature branch', () => {
      const repo = createRepo({ remote: true, originHead: true });
      const bay = addWorktree(repo, 'feat/thing');
      assert.equal(resolveLeg(bay).docketOpen, true);
    });

    it('is false outside a repository', () => {
      assert.equal(resolveLeg(path.join(tempRoot(), 'missing')).docketOpen, false);
    });
  });

  it('names a remedy when it cannot tell what the branch changed', () => {
    // The stalled-operator case: every `stampPath` leg reports not-done forever, and this warning is
    // the only signal saying why. A warning that names no way out leaves the tool wedged.
    const repo = createRepo({ branch: 'wip', remote: false });

    const result = resolve(repo);
    const warning = result.warnings.find((text) => /no leg will stamp/.test(text));
    assert.ok(warning, `expected a stalled-diff warning, got ${JSON.stringify(result.warnings)}`);
    assert.match(warning, /wip/);
    assert.match(warning, /git fetch origin main:main/);
    assert.match(warning, /set-head/);
  });
});

describe('shipped papers do not stamp a docket', () => {
  it('reports no docket on a base branch carrying shipped ideation papers', () => {
    const repo = createRepo({ remote: true, originHead: true });
    commitPapers(repo, {
      'docs/ideation/shipped/contract.md': '# shipped\n',
      'docs/ideation/shipped/contract-data.json': '{}\n',
    });

    const state = resolveLeg(repo);
    assert.equal(state.docketOpen, false);
    assert.equal(state.leg, 'bay');
    assert.deepEqual(state.completed, []);
  });

  it('reports ideate in a fresh bay, not specify', () => {
    const repo = createRepo({ remote: true, originHead: true });
    commitPapers(repo, {
      'docs/ideation/shipped/contract.md': '# shipped\n',
      'docs/ideation/shipped/contract-data.json': '{}\n',
    });
    const bay = addWorktree(repo, 'feat/thing');

    const state = resolveLeg(bay);
    assert.equal(state.docketOpen, true);
    assert.equal(state.leg, 'ideate');
    assert.deepEqual(state.completed, ['bay']);
  });

  it('pins the trunk to bay even when an unscoped stampCmd matches history', () => {
    // `stampCmd` is unscoped by design, so a completed-but-unarchived change left in history stamps
    // `execute` and walks the position past every leg before it. The render then hands the operator
    // `/waybill:start <change-id>`, a command that cannot succeed. The base branch has no docket, so
    // it has no position: it reports the first leg, with nothing behind it.
    const repo = createRepo({ remote: true, originHead: true });
    commitPapers(repo, { 'openspec/changes/add-thing/tasks.md': '- [x] a\n- [x] b\n' });

    const state = resolveLeg(repo);
    assert.equal(state.docketOpen, false);
    assert.equal(state.leg, 'bay');
    assert.equal(state.index, 1);
    assert.match(state.booking.path, /waybill-bay\.md$/);
    // A docket that does not exist cannot report progress: `next --json` would otherwise print
    // `docketOpen: false` beside a list of completed legs.
    assert.deepEqual(state.completed, []);
    assert.deepEqual(state.skipped, []);
    // Nor can it name a change in flight. `discoverChangeId` walks the whole `openspec/changes`
    // directory, so a shipped change would otherwise be interpolated into the waybill as the
    // docket's own — an operator-hostile handoff for a docket that does not exist.
    assert.equal(state.changeId, null);
  });

  it('does not stamp execute in a fresh bay from a finished change on the trunk', () => {
    const repo = createRepo({ remote: true, originHead: true });
    commitPapers(repo, { 'openspec/changes/add-thing/tasks.md': '- [x] a\n- [x] b\n' });
    const bay = addWorktree(repo, 'feat/thing');

    const state = resolve(bay);
    assert.deepEqual(state.completed, ['bay']);
    assert.deepEqual(state.skipped, []);
  });

  it('stamps ideate once this docket writes its own papers', () => {
    const repo = createRepo({ remote: true, originHead: true });
    commitPapers(repo, { 'docs/ideation/shipped/contract.md': '# shipped\n' });
    const bay = addWorktree(repo, 'feat/thing');
    writeFile(path.join(bay, 'docs', 'ideation', 'live', 'contract.md'), '# Contract\n');

    assert.equal(resolveLeg(bay).completed.includes('ideate'), true);
  });
});

describe('the change id is scoped to the branch', () => {
  /**
   * A docket that branched after `inherited` shipped to the trunk, with its ideation papers written.
   *
   * @param {Record<string,string>} inherited path relative to the repo root -> contents, committed
   *   to the trunk before the docket branches
   * @returns {string} the bay
   */
  function docketAfter(inherited) {
    const repo = createRepo({ remote: true, originHead: true });
    commitPapers(repo, inherited);
    const bay = addWorktree(repo, 'feat/thing');
    writeFile(path.join(bay, 'docs', 'ideation', 'thing', 'contract.md'), '# Contract\n');
    return bay;
  }

  const listStub = (rows) =>
    stubBin(
      'openspec',
      [
        'if [ "$1" = "--version" ]; then echo "1.9.0"; exit 0; fi',
        `echo '${JSON.stringify({ changes: rows, root: { path: '.', source: 'x' } })}'`,
      ].join('\n'),
    );

  it('names no change when the only one on disk shipped before the docket branched', () => {
    const bay = docketAfter({ 'openspec/changes/shipped/tasks.md': '- [x] a\n- [x] b\n' });

    const state = resolve(bay);
    assert.equal(state.leg, 'specify');
    assert.equal(state.changeId, null);
    const lines = renderWaybill(state).split('\n').map((line) => line.trim());
    assert.equal(lines.includes('/spec:propose'), true, lines.join('\n'));
    assert.equal(lines.some((line) => line.includes('shipped')), false, lines.join('\n'));
  });

  it('names no inherited change even when it is unfinished', () => {
    const bay = docketAfter({ 'openspec/changes/inherited/tasks.md': '- [ ] a\n' });

    const state = resolve(bay);
    assert.equal(state.leg, 'specify');
    assert.equal(state.changeId, null);
  });

  it('chooses the docket\'s own change over an inherited one, for the id and the count', () => {
    // `a-inherited` sorts first and is unfinished, so an unscoped walk would pick it.
    const bay = docketAfter({ 'openspec/changes/a-inherited/tasks.md': '- [ ] a\n- [ ] b\n' });
    writeFile(path.join(bay, 'openspec', 'changes', 'mine', 'tasks.md'), '- [x] a\n- [ ] b\n- [ ] c\n');

    const state = resolve(bay);
    assert.equal(state.leg, 'execute');
    assert.equal(state.changeId, 'mine');
    assert.deepEqual(state.progress, { done: 1, total: 3, source: 'tasks-md', changeId: 'mine' });
  });

  it('owns a change the branch touched through any file, not just tasks.md', () => {
    const bay = docketAfter({
      'openspec/changes/a-other/tasks.md': '- [ ] a\n',
      'openspec/changes/continued/tasks.md': '- [ ] a\n',
      'openspec/changes/continued/proposal.md': '# Proposal\n',
    });
    writeFile(path.join(bay, 'openspec', 'changes', 'continued', 'proposal.md'), '# Proposal, revised\n');

    assert.equal(resolve(bay).changeId, 'continued');
  });

  it('does not adopt an inherited change the openspec CLI lists', () => {
    // Bookings that put the docket at execute with no change of its own on disk — exactly the case
    // where the CLI's own pick would otherwise be taken.
    const bay = docketAfter({ 'openspec/changes/inherited/tasks.md': '- [ ] a\n' });
    const bookings = new Map([...loadBookings(BUILTIN_BOOKINGS, { knownLegs: BOOKABLE_IDS }), ...bookingMap({
      'specify.md': ['---', 'leg: specify', 'command: /s', 'model: m', 'stampPath: docs/ideation/*/contract.md', '---', ''].join('\n'),
      'execute.md': ['---', 'leg: execute', 'command: /e', 'model: m', 'stampCmd: exit 1', '---', ''].join('\n'),
    })]);
    const stub = listStub([{ name: 'inherited', completedTasks: 0, totalTasks: 1 }]);

    const state = withPath(`${stub}:${absent()}`, () => resolveLeg(bay, bookings));
    assert.equal(state.leg, 'execute');
    assert.equal(state.changeId, null);
    assert.equal(state.progress.changeId, null);
  });

  it('reads an archived change of this docket as specify, execute and archive done', () => {
    const bay = docketAfter({ 'openspec/changes/inherited/tasks.md': '- [ ] a\n' });
    writeFile(path.join(bay, 'openspec', 'changes', 'archive', '2026-09-15-mine', 'tasks.md'), '- [x] a\n- [x] b\n');

    const state = resolve(bay);
    assert.deepEqual(state.completed, ['bay', 'ideate', 'specify', 'execute', 'archive']);
    // `review` rather than `cleanup`: the work is finished and the stub forge reports nothing open.
    assert.equal(state.leg, 'review');
  });

  it('stamps execute on the docket\'s own finished change despite an unfinished inherited one', () => {
    const bay = docketAfter({ 'openspec/changes/inherited/tasks.md': '- [ ] a\n' });
    writeFile(path.join(bay, 'openspec', 'changes', 'mine', 'tasks.md'), '- [x] a\n');

    // Execute is stamped; the change is still active, so the docket waits on the archive leg.
    assert.equal(resolve(bay).leg, 'archive');
  });

  it('does not stamp execute on a docket\'s own change with no tasks in it', () => {
    const bay = docketAfter({ 'README.md': '# Repo\n' });
    writeFile(path.join(bay, 'openspec', 'changes', 'mine', 'tasks.md'), '# Tasks\n');

    assert.equal(resolve(bay).leg, 'execute');
  });

  it('names no change when the branch diff cannot be computed', () => {
    const repo = createRepo({ branch: 'wip', remote: false });
    writeFile(path.join(repo, 'openspec', 'changes', 'add-thing', 'tasks.md'), '- [ ] a\n');

    const state = resolve(repo);
    assert.equal(state.docketOpen, true);
    assert.ok(state.warnings.some((text) => /no leg will stamp/.test(text)));
    assert.equal(state.changeId, null);
  });
});

describe('the archive leg', () => {
  const EXAMPLES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'examples');

  /**
   * Move the docket's active change under `openspec/changes/archive/`, exactly as the archive
   * leg's carrier does.
   *
   * @param {string} dir
   */
  function archiveChange(dir) {
    const target = path.join(dir, 'openspec', 'changes', 'archive', ARCHIVED_CHANGE);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.renameSync(path.join(dir, 'openspec', 'changes', CHANGE_ID), target);
  }

  it('archive leg: a fully ticked active change resolves to archive', () => {
    const result = resolve(archiveFixture().dir);

    assert.equal(result.leg, 'archive');
    assert.equal(result.booking.command, '/spec:archive');
    assert.equal(result.changeId, CHANGE_ID);
  });

  it('archive leg: an archived change of the docket\'s own resolves to review', () => {
    // Committed on the branch rather than left untracked, so it is in the branch's diff the way a
    // real archive leg leaves it: the carrier commits the move.
    const repo = createRepo({ remote: true, originHead: true });
    const bay = addWorktree(repo, 'feat/thing');
    commitPapers(bay, {
      'docs/ideation/thing/contract.md': '# Contract\n',
      [`openspec/changes/archive/${ARCHIVED_CHANGE}/tasks.md`]: '- [x] a\n- [x] b\n',
    });

    const result = resolve(bay);
    assert.equal(result.leg, 'review');
    assert.equal(result.changeId, null);
    assert.deepEqual(result.completed, ['bay', 'ideate', 'specify', 'execute', 'archive']);

    // The same state with a request open has moved on past review.
    assert.equal(resolve(bay, undefined, 'open').leg, 'cleanup');
  });

  it('archive leg: an overlay that rebooks execute away from OpenSpec without rebooking archive stalls at archive', () => {
    // Pins the breaking change rather than papering over it: Waybill never skips the leg on its
    // own, so an overlay that leaves OpenSpec behind must rebook archive too.
    const fixture = ideateFixture();
    writeFile(path.join(fixture.dir, 'docs', 'ideation', 'thing', 'contract.md'), '# Contract\n');
    writeFile(path.join(fixture.dir, 'docs', 'plans', 'thing', 'plan.md'), '# Plan\n');
    writeFile(path.join(fixture.dir, 'docs', 'plans', 'thing', 'done.md'), '# Done\n');
    assert.equal(fs.existsSync(path.join(fixture.dir, 'openspec')), false, 'the premise: no openspec/ at all');

    const bookings = bookingsWith({
      'specify.md': ['---', 'leg: specify', 'command: /plan', 'model: m', 'stampPath: docs/plans/*/plan.md', '---', ''].join('\n'),
      'execute.md': ['---', 'leg: execute', 'command: /build', 'model: m', 'stampPath: docs/plans/*/done.md', '---', ''].join('\n'),
    });

    const result = resolve(fixture.dir, bookings);
    assert.deepEqual(result.completed, ['bay', 'ideate', 'specify', 'execute']);
    assert.equal(result.leg, 'archive');
    assert.equal(result.booking.command, '/spec:archive');
  });

  it('archive leg: a change archived on the trunk does not stamp the archive leg', () => {
    // The archive stamp is diff-scoped: a change some earlier docket archived on the default branch
    // is inherited, not this docket's work, and must not carry it past its own archive leg.
    const repo = createRepo({ remote: true, originHead: true });
    commitPapers(repo, { 'openspec/changes/archive/2025-12-01-shipped/tasks.md': '- [x] a\n' });
    const bay = addWorktree(repo, 'feat/thing');
    writeFile(path.join(bay, 'docs', 'ideation', 'thing', 'contract.md'), '# Contract\n');
    writeFile(path.join(bay, 'openspec', 'changes', CHANGE_ID, 'tasks.md'), '- [x] a\n- [x] b\n');

    const result = resolve(bay);
    assert.equal(result.leg, 'archive');
    assert.equal(result.changeId, CHANGE_ID);
  });

  it('archive leg: the superpowers-execute example walks through archive to review', () => {
    // `examples/` loaded as the overlay, as the README tells an operator to: its execute stamp must
    // keep passing once the change has moved under `archive/`, or the docket falls back to execute.
    const bookings = new Map([
      ...loadBookings(BUILTIN_BOOKINGS, { knownLegs: BOOKABLE_IDS }),
      ...loadBookings(EXAMPLES, { knownLegs: BOOKABLE_IDS }),
    ]);
    assert.equal(bookings.get('execute').command, 'superpowers:subagent-driven-development');

    const fixture = archiveFixture();
    assert.equal(resolve(fixture.dir, bookings).leg, 'archive');

    archiveChange(fixture.dir);
    assert.equal(resolve(fixture.dir, bookings).leg, 'review');
  });
});

describe('executeProgress', () => {
  /**
   * @param {string} tasks contents of `tasks.md`, or `null` to omit the file entirely
   * @returns {string} the repository root
   */
  function changeRepo(tasks) {
    const root = tempRoot();
    if (tasks !== null) writeFile(path.join(root, 'openspec', 'changes', CHANGE_ID, 'tasks.md'), tasks);
    return root;
  }

  /**
   * A branch diff touching each change's `tasks.md`, so the changes are this branch's own.
   *
   * @param {...string} ids
   * @returns {Set<string>}
   */
  const onBranch = (...ids) => new Set(ids.map((id) => `openspec/changes/${id}/tasks.md`));

  const count = (tasks) =>
    withPath(absent(), () => executeProgress(changeRepo(tasks), undefined, onBranch(CHANGE_ID)));

  it('reports an empty tasks list as 0 of 0 rather than as complete', () => {
    assert.deepEqual(count('# Tasks\n'), { done: 0, total: 0, source: 'tasks-md', changeId: CHANGE_ID });
  });

  it('reports 0 of 0 when there is no change at all', () => {
    assert.deepEqual(count(null), { done: 0, total: 0, source: 'tasks-md', changeId: null });
  });

  for (const [label, tasks, expected] of [
    ['0 of 3', '- [ ] a\n- [ ] b\n- [ ] c\n', { done: 0, total: 3 }],
    ['2 of 3', '- [x] a\n- [X] b\n- [ ] c\n', { done: 2, total: 3 }],
    ['3 of 3', '- [x] a\n- [x] b\n- [x] c\n', { done: 3, total: 3 }],
    ['nested indents', '- [x] a\n  - [ ] a.1\n\t- [ ] a.2\n', { done: 1, total: 3 }],
    ['asterisk and plus bullets', '* [x] a\n+ [ ] b\n', { done: 1, total: 2 }],
  ]) {
    it(`counts ${label}`, () => {
      const result = count(tasks);
      assert.equal(result.done, expected.done);
      assert.equal(result.total, expected.total);
    });
  }

  it('ignores checkboxes inside a fenced code block', () => {
    const tasks = ['- [x] real', '', '```md', '- [ ] example', '- [x] example', '```', '', '- [ ] also real', ''].join('\n');
    assert.deepEqual(count(tasks), { done: 1, total: 2, source: 'tasks-md', changeId: CHANGE_ID });
  });

  it('ignores checkboxes inside a tilde-fenced block', () => {
    const tasks = ['- [x] real', '~~~', '- [ ] example', '~~~', ''].join('\n');
    assert.equal(count(tasks).total, 1);
  });

  it('treats an unclosed fence as swallowing the rest of the file', () => {
    const tasks = ['- [x] real', '```', '- [ ] example', ''].join('\n');
    assert.equal(count(tasks).total, 1);
  });

  it('ignores archived changes when discovering the change id', () => {
    const root = tempRoot();
    writeFile(path.join(root, 'openspec', 'changes', 'archive', '2026-01-01-old', 'tasks.md'), '- [ ] a\n');
    writeFile(path.join(root, 'openspec', 'changes', CHANGE_ID, 'tasks.md'), '- [x] a\n');
    const changed = onBranch('archive/2026-01-01-old', CHANGE_ID);
    const result = withPath(absent(), () => executeProgress(root, undefined, changed));
    assert.equal(result.changeId, CHANGE_ID);
    assert.deepEqual([result.done, result.total], [1, 1]);
  });

  it('picks the first unfinished change by name when several are active', () => {
    const root = tempRoot();
    writeFile(path.join(root, 'openspec', 'changes', 'a-done', 'tasks.md'), '- [x] a\n');
    writeFile(path.join(root, 'openspec', 'changes', 'b-open', 'tasks.md'), '- [ ] a\n');
    writeFile(path.join(root, 'openspec', 'changes', 'c-open', 'tasks.md'), '- [ ] a\n');
    const changed = onBranch('a-done', 'b-open', 'c-open');
    assert.equal(withPath(absent(), () => executeProgress(root, undefined, changed)).changeId, 'b-open');
  });

  describe('with the openspec CLI on PATH', () => {
    /**
     * @param {string} script body of the stub, after the `--version` reply
     * @param {string} tasks contents of `tasks.md`
     * @returns {{done:number,total:number,source:string,changeId:string|null}}
     */
    function withStub(script, tasks = '- [ ] a\n- [ ] b\n') {
      const root = changeRepo(tasks);
      const stub = stubBin('openspec', ['if [ "$1" = "--version" ]; then echo "1.9.0"; exit 0; fi', script].join('\n'));
      return withPath(`${stub}:${absent()}`, () => executeProgress(root, undefined, onBranch(CHANGE_ID)));
    }

    const listJson = (rows) => `echo '${JSON.stringify({ changes: rows, root: { path: '.', source: 'x' } })}'`;

    it('prefers the CLI when it reports usable counts', () => {
      const result = withStub(listJson([{ name: CHANGE_ID, completedTasks: 5, totalTasks: 9 }]));
      assert.deepEqual(result, { done: 5, total: 9, source: 'openspec', changeId: CHANGE_ID });
    });

    it('falls back to the tasks list when the CLI emits malformed JSON', () => {
      assert.deepEqual(withStub('echo "not json"'), {
        done: 0,
        total: 2,
        source: 'tasks-md',
        changeId: CHANGE_ID,
      });
    });

    it('falls back to the tasks list when the CLI exits non-zero', () => {
      assert.equal(withStub('exit 1').source, 'tasks-md');
    });

    it('falls back to the tasks list when the JSON has the wrong shape', () => {
      assert.equal(withStub(listJson([{ name: CHANGE_ID, done: 5, total: 9 }])).source, 'tasks-md');
    });

    it('falls back to the tasks list when the CLI hangs', () => {
      assert.equal(withStub('sleep 30').source, 'tasks-md');
    });
  });
});
