import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { LEGS } from '../src/legs.js';
import {
  BRIEF,
  ENTER_BAY,
  NEXT_LEG,
  RUN,
  cdCommand,
  cdLines,
  renderBaySelect,
  renderFleet,
  renderPosition,
  renderSelect,
  renderWaybill,
  renderWaybillMarkdown,
} from '../src/waybill.js';
import { resolveLeg } from '../src/inference.js';
import { assertGolden, cleanupAll, createRepo, forgePath, git, tempRoot, withPath, writeFile } from './helpers/repo-fixture.js';
import { brainstormFixture } from './fixtures/brainstorm.js';
import { ideateFixture } from './fixtures/ideate.js';
import { noDocketFixture } from './fixtures/no-docket.js';
import { bayFixture } from './fixtures/bay.js';
import { specifyFixture } from './fixtures/specify.js';
import { CHANGE_ID, executeFixture } from './fixtures/execute.js';
import { archiveFixture } from './fixtures/archive.js';
import { ARCHIVED_CHANGE, reviewFixture } from './fixtures/review.js';
import { cleanupFixture } from './fixtures/cleanup.js';

after(cleanupAll);

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GOLDEN = path.join(HERE, 'golden');
const SRC = path.join(HERE, '..', 'src');

/**
 * The golden files are byte-exact, so neither the real openspec CLI nor the developer's own `gh`
 * or `glab` may influence what is rendered — the review leg's stamp asks a forge, and an
 * authenticated CLI would otherwise move the resolved leg and add a warning line to the output.
 * See {@link forgePath}.
 *
 * @param {string} dir
 * @param {'none'|'open'} [answer] whether the stub forge reports a request already open
 */
const resolve = (dir, answer) => withPath(forgePath(answer), () => resolveLeg(dir));

/** Nothing ignored, nothing to report — the shape every golden case is rendered against. */
const CLEAN = { ignored: [], warnings: [] };

/**
 * A synthetic inference result, so the rendering rules can be exercised without a repository.
 *
 * @param {Partial<import('../src/inference.js').Inference>} [overrides]
 * @returns {import('../src/inference.js').Inference}
 */
function state(overrides = {}) {
  return {
    leg: 'specify',
    index: 3,
    completed: ['bay', 'ideate'],
    skipped: [],
    booking: {
      leg: 'specify',
      command: '/spec:propose',
      model: 'placeholder-model',
      effort: 'high',
      handover: 'transfer',
      body: '',
      path: '/bookings/openspec-specify.md',
    },
    branch: 'feat/thing',
    docketOpen: true,
    changeId: 'add-thing',
    warnings: [],
    ...overrides,
  };
}

/** A fixed literal, because a bay under the temp root would differ on every run. */
const BAY = '/repo/.claude/worktrees/waybill-feat-session-handover';

/**
 * Three synthetic dockets, the shape `fleet(cwd, bookings)` returns.
 *
 * The branch names are three different widths on purpose: the position column is padded to the
 * longest branch, and a fleet whose branches all measured the same could not tell a padded column
 * from an unpadded one. Rebuilt per call so a test may attach warnings to one docket.
 *
 * @returns {import('../src/fleet.js').Docket[]}
 */
function dockets() {
  return [
    {
      branch: 'feat/session-handover',
      path: BAY,
      state: state({ branch: 'feat/session-handover', changeId: 'add-session-handover' }),
    },
    {
      branch: 'fix/stamp-scoping',
      path: '/repo/.claude/worktrees/waybill-fix-stamp-scoping',
      state: state({
        branch: 'fix/stamp-scoping',
        leg: 'execute',
        index: 4,
        completed: ['bay', 'ideate', 'specify'],
        progress: { done: 4, total: 9, source: 'tasks-md', changeId: 'fix-stamp-scoping' },
      }),
    },
    {
      branch: 'feat/fleet-view',
      path: '/repo/.claude/worktrees/waybill-feat-fleet-view',
      state: state({ branch: 'feat/fleet-view', leg: 'ideate', index: 2, completed: ['bay'] }),
    },
  ];
}

/** The legs whose fixture is a linked worktree: everything after the bay is cut. */
const HAS_BAY = new Set(['ideate', 'specify', 'execute', 'archive', 'review', 'cleanup']);

describe('renderWaybill golden output', () => {
  // The third column is what the stub forge is told to answer. `review` and `cleanup` share a
  // fixture — identical on disk — so only an open request separates them.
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
    it(`renders the ${id} leg`, () => {
      assertGolden(GOLDEN, id, renderWaybill(resolve(build().dir, answer), CLEAN));
    });

    it(`renders the ${id} leg in markdown`, () => {
      // Every leg after `bay` is resolved inside a linked worktree, so its session handover is told
      // which bay it belongs to — the same fact the CLI passes from inside one.
      const route = HAS_BAY.has(id) ? { bay: BAY } : {};
      assertGolden(GOLDEN, id, renderWaybillMarkdown(resolve(build().dir, answer), CLEAN, route), 'md');
    });
  }

  it('renders no docket open on the base branch in markdown', () => {
    assertGolden(GOLDEN, 'no-docket', renderWaybillMarkdown(resolve(noDocketFixture().dir), CLEAN), 'md');
  });

  it('renders the same leg as a position, which is what `waybill status` prints', () => {
    assertGolden(GOLDEN, 'status', renderPosition(resolve(specifyFixture().dir), CLEAN));
  });

  it('renders a repository whose legs are all complete', () => {
    const repo = createRepo({ remote: true, originHead: true });

    const elsewhere = path.join(tempRoot(), 'off-convention');
    git(repo, ['worktree', 'add', '--no-track', '-b', 'feat/thing', elsewhere]);

    // Left uncommitted, deliberately: see the identical case in tests/inference.test.js — committing
    // these onto `feat/thing` would move its ref past `main` and `isMerged` would read false.
    writeFile(path.join(elsewhere, 'docs', 'ideation', 'thing', 'contract.md'), '# Contract\n');
    // Archived rather than active: a fully ticked active change is the archive leg, not the end.
    writeFile(path.join(elsewhere, 'openspec', 'changes', 'archive', ARCHIVED_CHANGE, 'tasks.md'), '- [x] a\n- [x] b\n');

    // `'open'`, because "every leg complete" now includes a leg that asks the forge: with nothing
    // open for the branch the walk would honestly stop at `review` and this case would not exist.
    const result = resolve(elsewhere, 'open');
    assert.equal(result.leg, null);
    assertGolden(GOLDEN, 'complete', renderWaybill(result, CLEAN));
  });

  it('renders no docket open on the base branch — the renderer\'s own answer, claimed by no verb', () => {
    // No CLI verb prints this block any more. `next` on the trunk reports the fleet and issues
    // nothing, and `new` stopped sharing it when the brainstorm left the route: it hands off an
    // off-route booking the trunk's own resolution never names, and has `tests/golden/new.txt`
    // of its own. Kept because it is the renderer's no-docket contract — the branch line with no
    // leg strip under it — which every surface that reaches this state still depends on.
    assertGolden(GOLDEN, 'no-docket', renderWaybill(resolve(noDocketFixture().dir), CLEAN));
  });

  it('renders the trunk identically whether or not papers shipped into its history', () => {
    // The two renders are byte-identical on purpose: the fixtures differ only in what they commit,
    // and identical output *is* the assertion that history no longer moves the render. Neither
    // golden file can catch a divergence on its own — each would simply be regenerated — so the
    // identity is asserted here rather than left to a reader to notice.
    assert.equal(
      renderWaybill(resolve(noDocketFixture().dir), CLEAN),
      renderWaybill(resolve(brainstormFixture().dir), CLEAN),
    );
  });
});

describe('fleet golden output', () => {
  it('renders the fleet, which is what `waybill status` prints on the trunk', () => {
    assertGolden(GOLDEN, 'fleet', renderFleet('main', dockets(), CLEAN));
  });

  it('renders the selection block, which is what `waybill next` prints on an ambiguous trunk', () => {
    assertGolden(GOLDEN, 'select', renderSelect('main', dockets(), CLEAN));
  });

  it('renders an empty fleet in the plural, which is not the leg-1 waybill', () => {
    assertGolden(GOLDEN, 'fleet-empty', renderFleet('main', [], CLEAN));
    // `no docket open` is the singular `no-docket.txt` opens with, and it means the opposite thing:
    // one branch with no docket on it, rather than a repository with nothing in flight. The two are
    // one character apart, so the distinction is asserted rather than left to the golden.
    assert.equal(renderFleet('main', [], CLEAN).includes('no docket open'), false);
  });

  it('renders the one-docket trunk answer: position, then the bay, then the waybill', () => {
    assertGolden(GOLDEN, 'trunk-one-docket', renderWaybill(dockets()[0].state, CLEAN, cdLines(BAY)));
  });

  it('renders the one-docket trunk answer in markdown, handing over to /waybill:next with no cd', () => {
    assertGolden(GOLDEN, 'trunk-one-docket', renderWaybillMarkdown(dockets()[0].state, CLEAN, { bay: BAY }), 'md');
  });
});

/**
 * The execute leg's synthetic state: the one leg whose RUN line carries a change id, which is what
 * a pasted `/waybill:next <branch>/execute` has to hand `/spec:apply`.
 */
const executeState = () =>
  state({
    leg: 'execute',
    index: 4,
    completed: ['bay', 'ideate', 'specify'],
    booking: { ...state().booking, leg: 'execute', command: '/spec:apply' },
  });

/** The keyed goldens render a `feat/thing` state, so the bay they enter is `feat/thing`'s. */
const THING_BAY = '/repo/.claude/worktrees/waybill-feat-thing';

describe('renderWaybillMarkdown keyed lines', () => {
  it('exports the literals commands/next.md keys on', () => {
    assert.deepEqual([ENTER_BAY, RUN, NEXT_LEG], ['ENTER BAY:', 'RUN:', 'NEXT LEG:']);
  });

  it('enters the bay and runs the named leg when it is the next one', () => {
    const route = { bay: THING_BAY, enter: true, token: 'execute' };
    assertGolden(GOLDEN, 'next-run', renderWaybillMarkdown(executeState(), CLEAN, route), 'md');
  });

  it('enters the bay and runs nothing when no leg is named', () => {
    const route = { bay: THING_BAY, enter: true };
    assertGolden(GOLDEN, 'next-branch-only', renderWaybillMarkdown(executeState(), CLEAN, route), 'md');
  });

  it('names the actual next leg, and runs nothing, when the named one is stale', () => {
    const route = { bay: THING_BAY, enter: true, token: 'execute' };
    assertGolden(GOLDEN, 'next-stale-leg', renderWaybillMarkdown(state(), CLEAN, route), 'md');
  });

  it('puts the keyed lines above everything else, ENTER BAY first', () => {
    const output = renderWaybillMarkdown(executeState(), CLEAN, { bay: BAY, enter: true, token: 'execute' });
    assert.ok(output.startsWith(`ENTER BAY: ${BAY}\n\nRUN: /spec:apply add-thing\n\n\`\`\`text\n`));
  });

  it('carries the raw booking command on RUN, never the /waybill:next line that would loop', () => {
    const output = renderWaybillMarkdown(executeState(), CLEAN, { bay: BAY, token: 'execute' });
    assert.match(output, /^RUN: \/spec:apply add-thing$/m);
    assert.equal(output.includes('ENTER BAY'), false);
  });

  it('runs cleanup with the branch as its argument, the one leg that takes a branch', () => {
    const cleanup = state({
      leg: 'cleanup',
      index: LEGS.findIndex((leg) => leg.id === 'cleanup') + 1,
      completed: LEGS.map((leg) => leg.id).filter((id) => id !== 'cleanup'),
      booking: { ...state().booking, leg: 'cleanup', command: '/waybill:cleanup', handover: 'through', argument: 'branch' },
    });
    const output = renderWaybillMarkdown(cleanup, CLEAN, { bay: THING_BAY, token: 'cleanup' });
    assert.match(output, /^RUN: \/waybill:cleanup feat\/thing$/m);
    assert.equal(output.includes('ENTER BAY'), false);
  });

  it('prints no keyed line for a token on a docket with every leg complete', () => {
    const done = state({ leg: null, index: LEGS.length, completed: LEGS.map((leg) => leg.id), booking: undefined });
    const output = renderWaybillMarkdown(done, CLEAN, { bay: BAY, token: 'execute' });
    assert.equal(/^(RUN|NEXT LEG):/m.test(output), false);
  });

  it('prints no RUN for a named leg with no booking bound, since there is nothing to run', () => {
    const output = renderWaybillMarkdown(state({ booking: undefined }), CLEAN, { bay: BAY, token: 'specify' });
    assert.equal(/^RUN:/m.test(output), false);
  });
});

/** The ideate leg's synthetic state: brief-taking, and the one whose brief carries the brainstorm. */
const ideateState = () =>
  state({
    leg: 'ideate',
    index: 2,
    completed: ['bay'],
    changeId: null,
    booking: { ...state().booking, leg: 'ideate', command: '/ideation:ideation', brief: 'what was settled' },
  });

/** The specify leg's, before any change exists on disk — so `RUN:` carries no change id. */
const specifyState = () => state({ changeId: null, booking: { ...state().booking, brief: 'what was settled' } });

/**
 * A hand-built `route.context`, the shape `briefContext` (`src/brief.js`) gathers from a bay.
 *
 * @param {string} leg
 * @param {Partial<import('../src/waybill.js').BriefContext>} [overrides]
 * @returns {import('../src/waybill.js').BriefContext}
 */
function context(leg, overrides = {}) {
  return {
    leg,
    path: `${THING_BAY}/.waybill/handoff/${leg}.html`,
    exists: true,
    bay: THING_BAY,
    ideationDir: null,
    skipped: [],
    after: leg === 'ideate' ? 'specify' : 'execute',
    ...overrides,
  };
}

/** @param {string} output @returns {string} the `RUN:` line, without its newline */
const runLine = (output) => output.split('\n').find((line) => line.startsWith(`${RUN} `));

describe('renderWaybillMarkdown with a brief', () => {
  it('exports the literal commands/next.md and commands/bay.md key on', () => {
    assert.equal(BRIEF, 'BRIEF:');
  });

  it('hands the ideate leg its brief on RUN', () => {
    const route = { bay: THING_BAY, enter: true, token: 'ideate', context: context('ideate') };
    assertGolden(GOLDEN, 'ideate-brief', renderWaybillMarkdown(ideateState(), CLEAN, route), 'md');
  });

  it('says so on RUN when no brief was written for the ideate leg', () => {
    const route = { bay: THING_BAY, enter: true, token: 'ideate', context: context('ideate', { exists: false }) };
    assertGolden(GOLDEN, 'ideate-no-brief', renderWaybillMarkdown(ideateState(), CLEAN, route), 'md');
  });

  it('hands the specify leg its brief and the ideation directory on RUN', () => {
    const route = {
      bay: THING_BAY,
      enter: true,
      token: 'specify',
      context: context('specify', { ideationDir: 'docs/ideation/thing' }),
    };
    assertGolden(GOLDEN, 'specify-brief', renderWaybillMarkdown(specifyState(), CLEAN, route), 'md');
  });

  it('announces an unwritten brief on a display run, above the position and after ENTER BAY', () => {
    const unwritten = context('ideate', { exists: false });
    const line = `BRIEF: ideate ${unwritten.path}`;

    const plain = renderWaybillMarkdown(ideateState(), CLEAN, { bay: THING_BAY, context: unwritten });
    assert.ok(plain.startsWith(`${line}\n\n\`\`\`text\n`));

    const entered = renderWaybillMarkdown(ideateState(), CLEAN, { bay: THING_BAY, enter: true, context: unwritten });
    assert.ok(entered.startsWith(`ENTER BAY: ${THING_BAY}\n\n${line}\n\n\`\`\`text\n`));
  });

  it('announces nothing once the brief exists', () => {
    const output = renderWaybillMarkdown(ideateState(), CLEAN, { bay: THING_BAY, context: context('ideate') });
    assert.equal(output.includes('BRIEF:'), false);
  });

  it('announces nothing for a route with no context', () => {
    for (const route of [{ bay: THING_BAY }, { bay: THING_BAY, context: null }]) {
      assert.equal(renderWaybillMarkdown(ideateState(), CLEAN, route).includes('BRIEF:'), false);
    }
  });

  it('announces nothing beside NEXT LEG, when the named leg is stale', () => {
    const route = { bay: THING_BAY, token: 'execute', context: context('ideate', { exists: false }) };
    const output = renderWaybillMarkdown(ideateState(), CLEAN, route);
    assert.match(output, /^NEXT LEG: ideate$/m);
    assert.equal(output.includes('BRIEF:'), false);
    assert.equal(output.includes('Brief:'), false);
  });

  it('never announces on a run-mode document, written or not', () => {
    for (const exists of [true, false]) {
      const route = { bay: THING_BAY, token: 'ideate', context: context('ideate', { exists }) };
      assert.equal(renderWaybillMarkdown(ideateState(), CLEAN, route).includes('BRIEF:'), false);
    }
  });

  it('joins every field onto the one RUN line, in order', () => {
    const full = context('ideate', { ideationDir: 'docs/ideation/thing', skipped: ['specify', 'execute'] });
    const output = renderWaybillMarkdown(ideateState(), CLEAN, { bay: THING_BAY, token: 'ideate', context: full });
    assert.equal(
      runLine(output),
      `RUN: /ideation:ideation Brief: ${full.path} (read first) · branch feat/thing · bay ${THING_BAY}` +
        ' · ideation docs/ideation/thing · skipped specify,execute · next after this session: specify',
    );
  });

  it('omits the ideation, skipped and following-leg fields when there is nothing to put in them', () => {
    const bare = context('ideate', { exists: false, after: null });
    const output = renderWaybillMarkdown(ideateState(), CLEAN, { bay: THING_BAY, token: 'ideate', context: bare });
    assert.equal(runLine(output), `RUN: /ideation:ideation Brief: none written · branch feat/thing · bay ${THING_BAY}`);
  });

  it('keeps RUN on one line whatever the repository supplies', () => {
    const broken = context('ideate', { bay: '/repo/a\nb', path: '/repo/a\nb/.waybill/handoff/ideate.html' });
    const output = renderWaybillMarkdown(ideateState(), CLEAN, { bay: THING_BAY, token: 'ideate', context: broken });
    assert.match(runLine(output), /next after this session: specify$/);
  });

  it('keeps the runs annotation bare, so the display stays readable', () => {
    const route = { bay: THING_BAY, token: 'ideate', context: context('ideate') };
    const output = renderWaybillMarkdown(ideateState(), CLEAN, route);
    assert.match(output, /^→ runs `\/ideation:ideation`$/m);
  });

  it('leaves RUN alone for a leg that takes no brief', () => {
    const output = renderWaybillMarkdown(executeState(), CLEAN, { bay: THING_BAY, token: 'execute' });
    assert.match(output, /^RUN: \/spec:apply add-thing$/m);
  });
});

describe('renderFleet', () => {
  it('counts the dockets in the header, in the singular when there is exactly one', () => {
    const output = renderFleet('main', dockets().slice(0, 1), CLEAN);
    assert.equal(output.split('\n')[0], 'main · 1 docket open');
  });

  it('emits no DOCKETS heading at all when nothing is in flight', () => {
    assert.equal(renderFleet('main', [], CLEAN), 'main · no dockets open\n');
  });

  it('pads the branch column to the longest branch, so the positions line up', () => {
    const rows = renderFleet('main', dockets(), CLEAN)
      .split('\n')
      .filter((line) => line.startsWith('  ') && line.includes(' · '));
    assert.equal(rows.length, 3);
    assert.equal(new Set(rows.map((line) => line.indexOf(' · '))).size, 1);
  });

  it('carries execute progress inline, where the leg strip gives it a line of its own', () => {
    assert.match(
      renderFleet('main', dockets(), CLEAN),
      new RegExp(`^ {2}fix\\/stamp-scoping {5}· leg 4 of ${LEGS.length} \\(execute, 4 of 9 tasks\\)$`, 'm'),
    );
  });

  it('names the branch a warning came from, rather than blaming the repository at large', () => {
    const fleet = dockets();
    fleet[1].state.warnings = ['stampCmd missing binary `nope`: nope'];

    const output = renderFleet('main', fleet, CLEAN);
    assert.match(output, /^WARNINGS:$/m);
    assert.match(output, /^ {2}⚠ fix\/stamp-scoping: stampCmd missing binary `nope`: nope$/m);
  });

  it('reports an inspection finding alongside the dockets, as every other surface does', () => {
    const output = renderFleet('main', dockets(), { ignored: ['openspec/'], warnings: ['no diff'] });
    assert.match(output, /^IGNORED BY GIT:$/m);
    assert.match(output, /no diff/);
  });
});

describe('renderSelect', () => {
  it('carries the exact literal `commands/next.md` branches on', () => {
    assert.match(renderSelect('main', dockets(), CLEAN), /^SELECT A DOCKET:$/m);
  });

  it('names the command to re-run, after a blank line inside the same block', () => {
    assert.match(renderSelect('main', dockets(), CLEAN), /\(ideate\)\n\n {2}waybill next <branch>\n/);
  });

  it('keeps the warnings below the instruction rather than sorting them in between', () => {
    const fleet = dockets();
    fleet[0].state.warnings = ['could not read the diff'];

    const output = renderSelect('main', fleet, CLEAN);
    assert.ok(output.indexOf('waybill next <branch>') < output.indexOf('WARNINGS:'));
  });

  it('lists the same dockets in the same order as the fleet view', () => {
    const rows = (text) => text.split('\n').filter((line) => line.includes(' · ') && line.startsWith('  '));
    assert.deepEqual(rows(renderSelect('main', dockets(), CLEAN)), rows(renderFleet('main', dockets(), CLEAN)));
  });
});

describe('renderWaybillMarkdown', () => {
  /**
   * The body of every fence, opening and closing lines excluded.
   *
   * @param {string} output
   * @returns {string[][]}
   */
  const fences = (output) => {
    const bodies = [];
    let open = null;
    for (const line of output.split('\n')) {
      if (line.startsWith('```')) {
        if (open === null) open = [];
        else {
          bodies.push(open);
          open = null;
        }
      } else if (open !== null) open.push(line);
    }
    return bodies;
  };

  /** @param {Partial<import('../src/bookings.js').Booking>} booking */
  const markdown = (booking = {}, rest = {}) =>
    renderWaybillMarkdown(state({ ...rest, booking: { ...state().booking, ...booking } }), CLEAN);

  it('renders the findings in markdown as bullets, WARNINGS last', () => {
    assertGolden(
      GOLDEN,
      'findings',
      renderWaybillMarkdown(state({ warnings: ['inference said so'] }), {
        ignored: ['openspec/'],
        warnings: ['inspection said so'],
      }),
      'md',
    );
  });

  it('never puts two lines in one fence in markdown', () => {
    const output = renderWaybillMarkdown(state(), CLEAN, { bay: '/repo/bays/x' });
    // The first fence is the position block; every fence after it holds exactly one command.
    const commandFences = fences(output).slice(1);
    assert.deepEqual(
      commandFences.map((body) => body.length),
      commandFences.map(() => 1),
    );
    assert.deepEqual(commandFences.flat(), [
      '/clear',
      '/model placeholder-model',
      '/effort high',
      '/waybill:next feat/thing/specify',
    ]);
  });

  it('keeps the position in a text fence in markdown, so the strip keeps its line breaks', () => {
    const output = markdown();
    assert.ok(output.startsWith(`\`\`\`text\nfeat/thing · leg 3 of ${LEGS.length} (specify)\n  ✓ bay`));
  });

  it('has no /effort fence in markdown when the booking declares no effort', () => {
    assert.equal(markdown({ effort: undefined }).includes('/effort'), false);
  });

  it('puts custom handover prose in markdown as a paragraph before the first command fence', () => {
    const output = markdown({ handover: 'hand the laptop to Dave' });
    assert.match(output, /in order:\n\nhand the laptop to Dave\n\n```\n\/model placeholder-model\n```/);
    assert.equal(output.includes('/clear'), false);
  });

  it('hands a transfer leg with a bay over to /waybill:next, and prints no cd in markdown', () => {
    const output = renderWaybillMarkdown(state(), CLEAN, { bay: '/repo/bays/x' });
    assert.match(output, /```\n\/effort high\n```\n\n```\n\/waybill:next feat\/thing\/specify\n```/);
    // The leg's own command is named, but never as a fence: a fence is a block to paste, and the
    // wrapper above is the one the operator pastes.
    assert.equal(fences(output).flat().includes('/spec:propose add-thing'), false);
    assert.equal(output.includes('IN BAY'), false);
    assert.equal(output.includes('cd '), false);
  });

  it('names the command the wrapper runs, as prose under the last fence', () => {
    const output = renderWaybillMarkdown(state(), CLEAN, { bay: '/repo/bays/x' });
    assert.match(output, /```\n\/waybill:next feat\/thing\/specify\n```\n\n→ runs `\/spec:propose add-thing`\n/);
  });

  it('puts the annotation between the last fence and the booking body', () => {
    const booking = { ...state().booking, body: 'Do the thing.\n' };
    const output = renderWaybillMarkdown(state({ booking }), CLEAN, { bay: '/repo/bays/x' });
    assert.ok(output.endsWith('```\n\n→ runs `/spec:propose add-thing`\n\nDo the thing.\n'));
  });

  it('keeps the raw command in markdown when the docket has no bay to move into', () => {
    assert.match(markdown(), /```\n\/spec:propose add-thing\n```/);
    assert.equal(markdown().includes('/waybill:next'), false);
    // No wrapper, nothing to annotate: the fence already names the command.
    assert.equal(markdown().includes('→ runs'), false);
  });

  it('keeps the raw command on a through leg, whose session never leaves the bay', () => {
    const through = { ...state().booking, command: '/ideation:ideation', handover: 'through' };
    const output = renderWaybillMarkdown(state({ leg: 'ideate', booking: through }), CLEAN, { bay: BAY });
    assert.match(output, /```\n\/ideation:ideation add-thing\n```/);
    assert.equal(output.includes('/waybill:next'), false);
    assert.equal(output.includes('→ runs'), false);
  });

  it('carries the booking body unindented in markdown, after the last fence', () => {
    const output = markdown({ body: 'Do the thing.\n\nThen do the other thing.\n' });
    assert.ok(output.endsWith('```\n/spec:propose add-thing\n```\n\nDo the thing.\n\nThen do the other thing.\n'));
  });

  it('says there is nothing to hand off in markdown, with no fence', () => {
    const output = renderWaybillMarkdown(
      state({ leg: null, index: LEGS.length, completed: LEGS.map((leg) => leg.id), booking: undefined }),
      CLEAN,
    );
    assert.match(output, /^\*\*NEXT\*\* — nothing to hand off — every leg is complete$/m);
    assert.equal(fences(output).length, 1);
  });

  it('names the missing booking in markdown, with no fence', () => {
    const output = renderWaybillMarkdown(state({ leg: 'bay', index: 1, booking: undefined }), CLEAN);
    assert.match(
      output,
      /^\*\*NEXT\*\* — no booking is bound to the bay leg — add one under bookings\/ to give this leg a waybill$/m,
    );
    assert.equal(fences(output).length, 1);
  });

  it('shows only the header in markdown when no docket is open', () => {
    assert.ok(markdown({}, { docketOpen: false }).startsWith('```text\nfeat/thing · no docket open\n```\n'));
  });

  it('ends markdown with exactly one newline', () => {
    // The wrapper shapes too: with a body the annotation is mid-document, without one it is the
    // last line, which is the case that could pick up a second newline.
    const wrapped = (booking = {}) =>
      renderWaybillMarkdown(state({ booking: { ...state().booking, ...booking } }), CLEAN, { bay: BAY });
    for (const output of [
      markdown(),
      markdown({ body: 'Body.\n\n' }),
      wrapped(),
      wrapped({ body: 'Body.\n\n' }),
    ]) {
      assert.equal(output.endsWith('\n'), true);
      assert.equal(output.endsWith('\n\n'), false);
    }
  });
});

describe('cdCommand', () => {
  it('is the bare shell command, with no indent to ride along into a paste', () => {
    assert.equal(cdCommand('/repo/bays/x'), 'cd /repo/bays/x');
  });
});

/**
 * The rows `rankBranches` hands the renderer: one promoted by a signal, one plain, one with a bay.
 * Three widths again, for the padding.
 *
 * @returns {import('../src/picker.js').BranchRow[]}
 */
function branchRows() {
  return [
    { branch: 'feat/session-handover', bay: null, remote: false, isNew: false, reason: 'tmux window "session-handover"' },
    { branch: 'fix/stamp-scoping', bay: null, remote: false, isNew: false, reason: null },
    {
      branch: 'ideation/fleet-view',
      bay: '/repo/.claude/worktrees/waybill-ideation-fleet-view',
      remote: false,
      isNew: false,
      reason: null,
    },
  ];
}

describe('renderBaySelect', () => {
  it('renders the branch menu `waybill bay --list` prints', () => {
    assertGolden(GOLDEN, 'bay-select', renderBaySelect('main', branchRows()));
  });

  it('renders a suggested new branch first, marked new, with the signal behind it', () => {
    const rows = [
      { branch: 'feat/bay-picker', bay: null, remote: false, isNew: true, reason: 'tmux window "bay picker"' },
      ...branchRows().slice(1),
    ];
    assertGolden(GOLDEN, 'bay-select-new', renderBaySelect('main', rows));
  });

  it('marks a branch only origin has as remote, after the local ones without a bay', () => {
    const [promoted, plain, withBay] = branchRows();
    const rows = [
      promoted,
      plain,
      { branch: 'feat/fleet-dashboard', bay: null, remote: true, isNew: false, reason: null },
      withBay,
    ];
    assertGolden(GOLDEN, 'bay-select-remote', renderBaySelect('main', rows));
  });

  it('carries the exact literal `commands/bay.md` branches on', () => {
    assert.match(renderBaySelect('main', branchRows()), /^SELECT A BRANCH:$/m);
  });

  it('pads the branch column to the longest branch, so the statuses line up', () => {
    const rows = renderBaySelect('main', branchRows())
      .split('\n')
      .filter((line) => line.startsWith('  ') && line.includes(' · '));
    assert.equal(rows.length, 3);
    assert.equal(new Set(rows.map((line) => line.indexOf(' · '))).size, 1);
  });

  it('answers an empty list in one line naming the trunk and the verb, with no heading', () => {
    assert.equal(
      renderBaySelect('trunk', []),
      'no branches besides trunk — name one with `waybill bay <branch>`\n',
    );
  });
});

describe('cdLines', () => {
  it('renders the one shell instruction Waybill issues, indented like every other line', () => {
    assert.deepEqual(cdLines('/repo/bays/x'), ['  cd /repo/bays/x']);
  });

  it('suppresses the line when the operator is already standing in the bay', () => {
    assert.deepEqual(cdLines('/repo/bays/x', true), []);
  });

  it('is what puts an IN BAY block into a waybill, and drops the block with the line', () => {
    assert.match(
      renderWaybill(state(), CLEAN, cdLines('/repo/bays/x')),
      /^IN BAY:\n {2}cd \/repo\/bays\/x$/m,
    );
    assert.equal(renderWaybill(state(), CLEAN, cdLines('/repo/bays/x', true)).includes('IN BAY:'), false);
  });

  it('puts the bay block before NEXT, because the shell has to move before the session does', () => {
    const output = renderWaybill(state(), CLEAN, cdLines('/repo/bays/x'));
    assert.ok(output.indexOf('IN BAY:') < output.indexOf('NEXT:'));
  });

  it('leaves the in-a-bay waybill byte-identical when no bay is named', () => {
    assert.equal(renderWaybill(state(), CLEAN, []), renderWaybill(state(), CLEAN));
  });
});

describe('renderWaybill header and leg strip', () => {
  it('names the branch, the position, and the current leg', () => {
    assert.equal(
      renderWaybill(state(), CLEAN).split('\n')[0],
      `feat/thing · leg 3 of ${LEGS.length} (specify)`,
    );
  });

  it('drops the branch prefix entirely on a detached HEAD rather than printing null', () => {
    const first = renderWaybill(state({ branch: null }), CLEAN).split('\n')[0];
    assert.equal(first, `leg 3 of ${LEGS.length} (specify)`);
    assert.equal(first.includes('null'), false);
  });

  it('walks the leg list positionally, so completed legs after the current one keep their place', () => {
    const output = renderWaybill(
      state({ leg: 'bay', index: 1, completed: ['specify', 'ideate'], booking: undefined }),
      CLEAN,
    );
    assert.equal(output.split('\n')[1], '  ✓ ideate  ✓ specify');
    assert.equal(output.split('\n')[2], '  ▶ bay');
  });

  it('names a skipped leg rather than hiding it', () => {
    const output = renderWaybill(state({ skipped: ['ideate'] }), CLEAN);
    assert.match(output, /^ {2}⚠ ideate \(skipped\)$/m);
  });

  it('says every leg is complete when the walk fell off the end', () => {
    const output = renderWaybill(
      state({ leg: null, index: LEGS.length, completed: LEGS.map((leg) => leg.id), booking: undefined }),
      CLEAN,
    );
    assert.equal(output.split('\n')[0], `feat/thing · all ${LEGS.length} legs complete`);
    assert.equal(output.includes('▶'), false);
    assert.match(output, /NEXT:\n {2}nothing to hand off/);
  });
});

describe('renderWaybill progress', () => {
  const withProgress = (done, total) =>
    renderWaybill(
      state({
        leg: 'execute',
        index: 4,
        completed: ['bay', 'ideate', 'specify'],
        progress: { done, total, source: 'tasks-md', changeId: CHANGE_ID },
      }),
      CLEAN,
    );

  it('reports n of N beside the current leg', () => {
    assert.match(withProgress(2, 4), /^ {2}▶ execute \(2 of 4 tasks\)$/m);
  });

  it('reports 0 of 0 literally, never as complete', () => {
    const output = withProgress(0, 0);
    assert.match(output, /^ {2}▶ execute \(0 of 0 tasks\)$/m);
    assert.equal(output.includes('complete'), false);
  });

  it('reports n of n while the leg is still current', () => {
    assert.match(withProgress(4, 4), /^ {2}▶ execute \(4 of 4 tasks\)$/m);
  });

  it('omits the progress suffix on the five legs that carry none', () => {
    assert.match(renderWaybill(state(), CLEAN), /^ {2}▶ specify$/m);
  });
});

describe('renderWaybill NEXT block', () => {
  /**
   * @param {Partial<import('../src/bookings.js').Booking>} booking
   * @param {Partial<import('../src/inference.js').Inference>} [rest]
   */
  const next = (booking, rest = {}) =>
    renderWaybill(state({ ...rest, booking: { ...state().booking, ...booking } }), CLEAN);

  /**
   * The lines between `NEXT:` and the first blank line after it — the handover itself.
   *
   * @param {string} output
   * @returns {string[]}
   */
  const handover = (output) =>
    output
      .trimEnd()
      .split('\n\n')
      .find((section) => section.startsWith('NEXT:'))
      .split('\n')
      .slice(1);

  it('interpolates the command and the change id', () => {
    assert.match(next({}), /^\/spec:propose add-thing$/m);
  });

  it('omits the argument when no change has been scaffolded yet, with no trailing space', () => {
    assert.match(next({}, { changeId: null }), /^\/spec:propose$/m);
  });

  it('takes the branch instead when the booking asks for it', () => {
    // The cleanup leg's target finishes a *branch*; handing it a change id would name the wrong
    // thing entirely, and both facts are on the inference already.
    assert.match(next({ command: '/mar', argument: 'branch' }), /^\/mar feat\/thing$/m);
  });

  it('interpolates nothing at all when the booking asks for no argument', () => {
    const output = next({ command: 'superpowers:some-skill', argument: 'none' });
    assert.match(output, /^superpowers:some-skill$/m);
    assert.equal(output.includes('add-thing'), false);
  });

  it('omits a requested argument the repository cannot supply', () => {
    assert.match(next({ command: '/mar', argument: 'branch' }, { branch: null }), /^\/mar$/m);
  });

  it('lists a transfer handover as /clear, /model, /effort and the command, unindented, in order', () => {
    assert.deepEqual(handover(next({ model: 'some-model', effort: 'low', handover: 'transfer' })), [
      '/clear',
      '/model some-model',
      '/effort low',
      '/spec:propose add-thing',
    ]);
  });

  for (const value of ['through', undefined]) {
    it(`lists no /clear for a ${value ?? 'missing'} handover`, () => {
      assert.deepEqual(handover(next({ model: 'some-model', effort: 'low', handover: value })), [
        '/model some-model',
        '/effort low',
        '/spec:propose add-thing',
      ]);
    });
  }

  it('omits /effort entirely when the booking declares none, rather than defaulting', () => {
    const output = next({ model: 'some-model', effort: undefined });
    assert.deepEqual(handover(output), ['/clear', '/model some-model', '/spec:propose add-thing']);
    assert.equal(output.includes('effort'), false);
  });

  it('passes the model value through verbatim, qualifier and all', () => {
    assert.match(next({ model: 'some-model[1m]' }), /^\/model some-model\[1m\]$/m);
  });

  it('renders an unrecognised handover verbatim, indented above the commands, with no /clear', () => {
    assert.deepEqual(handover(next({ handover: 'hand the laptop to Dave', effort: undefined })), [
      '  hand the laptop to Dave',
      '/model placeholder-model',
      '/spec:propose add-thing',
    ]);
  });

  it('prints no caption and no "then run:" line under any handover', () => {
    for (const value of ['transfer', 'through', undefined, 'hand the laptop to Dave']) {
      const output = next({ handover: value });
      assert.equal(/^.*└ /m.test(output), false, `caption under ${value}`);
      assert.equal(/run:/.test(output), false, `run: line under ${value}`);
    }
  });

  it('carries the booking body through as the waybill prose, one blank line after the commands', () => {
    const output = next({ body: 'Do the thing.\n\nThen do the other thing.\n' });
    assert.match(output, /^\/spec:propose add-thing\n\n {2}Do the thing\.$/m);
    assert.match(output, /^ {2}Then do the other thing\.$/m);
    // A blank separator line must stay blank; indenting it would leave trailing whitespace.
    assert.equal(output.includes('  \n'), false);
  });

  it('says so plainly when no booking is bound to the leg, instead of emitting an empty block', () => {
    const output = renderWaybill(state({ leg: 'bay', index: 1, booking: undefined }), CLEAN);
    assert.match(output, /NEXT:\n {2}no booking is bound to the bay leg/);
    assert.match(output, /bookings\//);
  });
});

describe('renderPosition', () => {
  it('renders the header and the leg strip exactly as the waybill does', () => {
    const waybill = renderWaybill(state(), CLEAN).split('\n\n')[0];
    assert.equal(renderPosition(state(), CLEAN), `${waybill}\n`);
  });

  it('emits no NEXT block — that is the whole difference', () => {
    const output = renderPosition(state(), CLEAN);
    assert.equal(output.includes('NEXT:'), false);
    assert.equal(output.includes('/spec:propose'), false);
  });

  it('keeps the inspection and the warnings, which are position facts rather than waybill facts', () => {
    const output = renderPosition(state({ warnings: ['inference said so'] }), {
      ignored: ['openspec/'],
      warnings: ['inspection said so'],
    });
    assert.match(output, /^IGNORED BY GIT:$/m);
    assert.match(output, /inference said so/);
    assert.match(output, /inspection said so/);
  });

  it('still answers when the walk fell off the end, with no waybill to fall back on', () => {
    const output = renderPosition(state({ leg: null, booking: undefined }), CLEAN);
    assert.match(output, new RegExp(`all ${LEGS.length} legs complete`));
    assert.equal(output.includes('NEXT:'), false);
  });

  it('reports no docket open and suppresses the strip, exactly as the waybill does', () => {
    // The gate is one `state.docketOpen` check in each renderer, and `renderPosition`'s was covered
    // by reading the code only. `state()` carries four completed legs, so a broken gate would print
    // a tick row here.
    const output = renderPosition(state({ docketOpen: false }), CLEAN);
    assert.equal(output, 'feat/thing · no docket open\n');
    assert.equal(output.includes('✓'), false);
    assert.equal(output.includes('▶'), false);
  });

  it('always ends with exactly one trailing newline', () => {
    const output = renderPosition(state(), CLEAN);
    assert.equal(output.endsWith('\n'), true);
    assert.equal(output.endsWith('\n\n'), false);
  });
});

describe('renderWaybill reports what it could not do', () => {
  it('names every gitignored paper path', () => {
    const output = renderWaybill(state(), { ignored: ['openspec/', 'docs/ideation/'], warnings: [] });
    assert.match(output, /^IGNORED BY GIT:$/m);
    assert.match(output, /^ {2}⚠ openspec\/ /m);
    assert.match(output, /^ {2}⚠ docs\/ideation\/ /m);
  });

  it('omits the ignored block entirely when the repository is clean', () => {
    assert.equal(renderWaybill(state(), CLEAN).includes('IGNORED BY GIT'), false);
  });

  it('names the offending booking when a stamp could not run', () => {
    const output = renderWaybill(
      state({ warnings: ['/bookings/openspec-specify.md: stampCmd missing binary `nope`: nope'] }),
      CLEAN,
    );
    assert.match(output, /^WARNINGS:$/m);
    assert.match(output, /openspec-specify\.md/);
  });

  it('reports an inspection that could not answer alongside the inference warnings', () => {
    const output = renderWaybill(state({ warnings: ['inference said so'] }), {
      ignored: [],
      warnings: ['inspection said so'],
    });
    assert.match(output, /inference said so/);
    assert.match(output, /inspection said so/);
  });

  it('always ends with exactly one trailing newline', () => {
    const output = renderWaybill(state(), CLEAN);
    assert.equal(output.endsWith('\n'), true);
    assert.equal(output.endsWith('\n\n'), false);
  });
});

describe('criterion 2: no model name is hardcoded anywhere in src/', () => {
  /**
   * @param {string} dir
   * @returns {string[]}
   */
  function filesUnder(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? filesUnder(full) : [full];
    });
  }

  it('finds no model literal in any source file, comments included', () => {
    const offenders = filesUnder(SRC).filter((file) =>
      /(opus|sonnet|haiku)/i.test(fs.readFileSync(file, 'utf8')),
    );
    assert.deepEqual(offenders, [], 'model names must live in bookings/, never in src/');
  });
});
