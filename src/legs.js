import fs from 'node:fs';

import { existingBay, inBay, isMerged, resolveBayPath } from './repo.js';

/**
 * @typedef {{id:string, owner:'booking'|'wrapper', progress?:boolean}} Leg
 */

/**
 * @typedef {{cwd:string, root:string, branch:string|null, base:string, docketOpen:boolean,
 *            changed:Set<string>|null}} RepoState
 *   `root` is the working tree the stamps resolve against; `base` is the default branch.
 *   `changed` is the current branch's diff against `base` (`null` when it could not be computed).
 */

/**
 * The leg model. Fixed and exported rather than configurable: this ordered list *is* the route.
 * No other code carries its length — every total the CLI renders and every total the suite asserts
 * derives from `LEGS.length`, and the fixture directory is counted against this list.
 *
 * What is invariant is the shape, not the count: `bay` anchors the route as the first leg that
 * leaves papers behind, `cleanup` terminates it, and booking-owned work runs between them.
 * `tests/legs.test.js` holds that line, and holds it without naming a number.
 *
 * `owner` says who supplies the *stamp*, not who supplies the waybill — the two wrapper-owned
 * legs still take their command and model from a booking, because the anchor and the terminus
 * must be relied on while everything they hand to is swappable. A `progress` leg's stamp is further
 * held to the docket's own task count — see `legIsDone` in `inference.js`.
 *
 * @type {Leg[]}
 */
export const LEGS = [
  { id: 'bay', owner: 'wrapper' },
  { id: 'ideate', owner: 'booking' },
  { id: 'specify', owner: 'booking' },
  { id: 'execute', owner: 'booking', progress: true },
  { id: 'review', owner: 'booking' },
  { id: 'cleanup', owner: 'wrapper' },
];

/**
 * Bookings that ship with Waybill but are not legs: the conversation that decides whether to build
 * happens before the route starts, leaves nothing on disk, and so cannot be a leg without a stamp
 * that judges it backwards.
 *
 * A plain list of ids, not a category with behaviour. Nothing reads it today but
 * {@link BOOKABLE_IDS}, which is what keeps the loader from rejecting the binding.
 *
 * @type {string[]}
 */
export const OFF_ROUTE_BOOKINGS = ['brainstorm'];

/**
 * Every id a shipped or overlaid booking may legitimately bind — the route, plus the off-route
 * bookings. This is the set `loadBookings` is given: a booking naming anything else is a typo or a
 * retired id, and is rejected with the offending file named.
 *
 * Derived here rather than concatenated at each call site, so the route and the off-route list
 * cannot drift apart between one caller and the next.
 *
 * @type {string[]}
 */
export const BOOKABLE_IDS = [...LEGS.map((leg) => leg.id), ...OFF_ROUTE_BOOKINGS];

/**
 * Where the current branch's bay is: the worktree git has it checked out in, wherever that is, and
 * otherwise where {@link resolveBayPath} would cut it. `null` when there is no branch to derive it
 * from — a detached HEAD and a directory outside any repository both land here.
 *
 * git is asked first so a bay cut under an older default (`.claude/worktrees/<repo>-<branch>`), or
 * by hand anywhere, is still this docket's bay rather than one the route says was never cut.
 *
 * @param {RepoState} state
 * @returns {string|null}
 */
function bayPath(state) {
  if (!state.branch) return null;
  try {
    return existingBay(state.branch, state.cwd) ?? resolveBayPath(state.branch, state.cwd);
  } catch {
    return null;
  }
}

/**
 * The `bay` leg is done once the isolated tree exists — either we are standing in it, or git has
 * the branch checked out in a linked worktree, or a directory sits where {@link resolveBayPath} says
 * it should.
 *
 * @param {RepoState} state
 * @returns {boolean}
 */
export function bayIsDone(state) {
  if (inBay(state.cwd)) return true;
  const target = bayPath(state);
  return target !== null && fs.existsSync(target);
}

/**
 * The `cleanup` leg is done once the work has landed and its tree is gone.
 *
 * Standing on the default branch is explicitly *not* done: there is no feature branch to fold back
 * in yet, and treating that as a completed cleanup would report every untouched repository as
 * having finished the route.
 *
 * "No bay remains" goes through the same {@link bayPath} as {@link bayIsDone}, so the two stamps
 * agree about what "the bay" is: a worktree holding the branch anywhere keeps the leg open, and so
 * does a directory at the resolved path.
 *
 * @param {RepoState} state
 * @returns {boolean}
 */
export function cleanupIsDone(state) {
  const { branch, base } = state;
  if (!branch || branch === base) return false;
  if (!isMerged(branch, base, state.cwd)) return false;
  const target = bayPath(state);
  return target !== null && !fs.existsSync(target);
}

/**
 * The legs that judge themselves rather than through a booking — the route's anchor and its
 * terminus. Every other leg is judged purely by its booking's stamp, so adding a leg to {@link LEGS}
 * needs no edit to the inference walk.
 *
 * Keyed by id and cross-checked against `owner` in `tests/legs.test.js`, rather than derived from
 * `owner === 'wrapper'` here: a derived lookup would fail silently for a future wrapper leg with no
 * entry — the leg would read as never done and the route would stall there forever — where the test
 * turns the same mistake into a named failure at development time.
 *
 * Declared below both functions, not above: `const` bindings are not hoisted, so a table placed
 * before them throws on import and takes every `waybill` invocation with it.
 *
 * A Map rather than an object literal, for the reason `ARGUMENT_SOURCES` in `src/waybill.js` is one:
 * a lookup table should not answer for keys it was never given.
 *
 * @type {Map<string, (state: RepoState) => boolean>}
 */
export const WRAPPER_STAMPS = new Map([
  ['bay', bayIsDone],
  ['cleanup', cleanupIsDone],
]);
