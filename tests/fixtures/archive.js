import path from 'node:path';

import { writeFile } from '../helpers/repo-fixture.js';
import { specifyFixture } from './specify.js';
import { CHANGE_ID } from './execute.js';

const TASKS = ['# Tasks', '', '- [x] 1.1 Scaffold', '- [x] 1.2 Implement', '  - [X] 1.3 Test', ''].join('\n');

/**
 * A repository frozen at the `archive` leg: every task of the change is ticked, so `execute` is
 * done, but the change is still **active** under `openspec/changes/` — nothing on the branch has
 * archived it yet.
 *
 * This is the body `reviewFixture` used to carry. Inserting `archive` between `execute` and
 * `review` moved what a fully ticked active change honestly resolves to, so the body moved with it
 * rather than being copied; `review.js` now writes the same tasks under the archived path.
 *
 * @param {string} [branch]
 * @returns {import('../helpers/repo-fixture.js').LegFixture}
 */
export function archiveFixture(branch = 'feat/thing') {
  const fixture = specifyFixture(branch);
  writeFile(path.join(fixture.dir, 'openspec', 'changes', CHANGE_ID, 'tasks.md'), TASKS);
  return fixture;
}
