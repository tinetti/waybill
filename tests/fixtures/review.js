import path from 'node:path';

import { writeFile } from '../helpers/repo-fixture.js';
import { specifyFixture } from './specify.js';
import { CHANGE_ID } from './execute.js';

const TASKS = ['# Tasks', '', '- [x] 1.1 Scaffold', '- [x] 1.2 Implement', '  - [X] 1.3 Test', ''].join('\n');

/** Where the docket's change lands once the archive leg has moved it. */
export const ARCHIVED_CHANGE = `2026-01-01-${CHANGE_ID}`;

/**
 * A repository frozen at the `review` leg: every task is ticked and the change has been archived on
 * this branch — its `tasks.md` sits under `openspec/changes/archive/`, no active change remains —
 * and the feature bay is still on disk with nothing yet opened for it on the forge.
 *
 * The fully ticked *active* change this fixture used to write now means `archive`, so that body
 * moved to `tests/fixtures/archive.js`. `cleanupFixture` delegates here, because `review` and
 * `cleanup` are identical on disk; they differ only in forge state, which is not on disk at all —
 * see `tests/fixtures/cleanup.js`.
 *
 * @param {string} [branch]
 * @returns {import('../helpers/repo-fixture.js').LegFixture}
 */
export function reviewFixture(branch = 'feat/thing') {
  const fixture = specifyFixture(branch);
  writeFile(path.join(fixture.dir, 'openspec/changes/archive', ARCHIVED_CHANGE, 'tasks.md'), TASKS);
  return fixture;
}
