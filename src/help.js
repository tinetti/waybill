import path from 'node:path';

import { BOOKABLE_IDS, LEGS } from './legs.js';
import { resolveBookings } from './bookings.js';

/**
 * The page's hard line budget, counted with blank lines. Exported so the test asserts against this
 * constant rather than a second literal that could drift from it.
 */
export const MAX_LINES = 45;

/**
 * How to say a leg's stamp when no booking field says it well. Purely a display map for this page —
 * distinct from the behavioural `STAMPS` in `src/legs.js`, which decides whether a leg is done.
 *
 * `bay` and `cleanup` judge themselves in `src/legs.js` rather than through a booking, so there is
 * no booking field to read the phrase from. `review` has a booking, but its stamp is a `stampCmd`
 * asking the forge — the one stock leg whose mark is outside the repository, which the generic
 * `repo state` fallback would misdescribe. `archive` stamps by path, but its glob under
 * `openspec/changes/archive/` ends in `tasks.md` — the same basename specify's row shows, which
 * would leave the two legs indistinguishable on the page.
 */
const STAMP_LABELS = {
  bay: 'bay exists',
  archive: 'change archived',
  review: 'request open',
  cleanup: 'merged, bay gone',
};

/** Stands in for a carrier or a stamp the bookings in force could not supply. */
const NONE = '—';

const INTRO = [
  'waybill — the route, the words, and the verbs',
  '',
  'FROM ZERO',
  '  1. On the trunk:        /waybill:new         the off-route brainstorm',
  '  2. Once the idea holds: /waybill:bay feat/x  cut branch and bay, and move in',
  '  3. Every new session:   /waybill:next        the waybill for the next leg',
  '  4. Paste what it prints: /waybill:next <branch>/<leg> runs the leg',
  '',
  'ROUTE',
];

const OUTRO = [
  '',
  'WORDS',
  '  trunk    the default branch; efforts begin here, and no docket is open on it',
  '  docket   the branch; open whenever anything but the trunk is checked out',
  '  bay      the docket\'s own worktree, so the main checkout is never touched',
  '  leg      one stage of the route, run in one session',
  '  stamp    the mark a leg leaves in the repo; how waybill knows it is done',
  '  booking  which carrier, model and effort run a leg; swappable per machine',
  '  carrier  the command a booking names for its leg',
  '  waybill  the instruction for exactly one leg, issued fresh every session',
  '',
  'COMMANDS',
  '  /waybill:new              begin an effort: the brainstorm, then a bay handoff',
  '  /waybill:bay [<branch>]   cut the branch and its bay, move in, then hand off',
  '  /waybill:next [<branch>]  where this docket stands, and the next leg\'s waybill',
  '  /waybill:status           where it stands, or the whole fleet on the trunk',
  '  /waybill:brief [<branch>] where the next leg\'s brief goes, and what to say',
  '  /waybill:fleet            every open docket in every repo at or below here',
  '  /waybill:doctor           can this machine run the route, and what to fix',
  '',
  'Why: nothing is tracked — every leg is judged by its stamp, read off the repo.',
  '     One waybill per session: the map is yours, the waybill is the handler\'s.',
  '',
  'Ride-along, glossary and reference: docs/guide/ in the waybill repo',
];

/**
 * What marks a leg done, as the route shows it. The first rule that applies wins.
 *
 * @param {import('./legs.js').Leg} leg
 * @param {import('./bookings.js').Booking} booking
 * @returns {string}
 */
function stampOf(leg, booking) {
  if (STAMP_LABELS[leg.id]) return STAMP_LABELS[leg.id];
  if (leg.progress) return 'all tasks ticked';
  if (booking.stampPath) return path.posix.basename(booking.stampPath);
  return 'repo state';
}

/**
 * The route's column labels. A row like any other for width purposes: when the bookings cannot be
 * read every carrier is `—`, narrower than `CARRIER`, so a header padded outside the calculation
 * would sit out of line with the rows beneath it. `#` rather than a digit keeps it from reading as a
 * leg row.
 */
const HEADER = { index: '#', id: 'LEG', carrier: 'CARRIER', stamp: 'STAMP' };

/**
 * A header row, then one row per leg, generated from the leg model rather than from the bookings,
 * so a leg with no booking still gets its row and adding a leg changes the page with no edit here.
 * Header and legs share one width calculation and one template, so their columns cannot drift.
 *
 * @param {Map<string, import('./bookings.js').Booking>} bookings
 * @returns {string[]}
 */
function routeLines(bookings) {
  const legs = LEGS.map((leg, i) => {
    const booking = bookings.get(leg.id);
    return {
      index: String(i + 1),
      id: leg.id,
      carrier: booking?.command ?? NONE,
      stamp: booking ? stampOf(leg, booking) : NONE,
    };
  });
  const rows = [HEADER, ...legs];
  const width = (key) => Math.max(...rows.map((row) => [...row[key]].length));
  const pad = (text, size) => text + ' '.repeat(size - [...text].length);
  const [index, id, carrier] = [width('index'), width('id'), width('carrier')];

  return rows.map(
    (row) =>
      `  ${row.index.padStart(index)}  ${pad(row.id, id)}  ${pad(row.carrier, carrier)}  ${row.stamp}`,
  );
}

/**
 * The one-screen reference page: the from-zero walkthrough, the route, the words, and the verbs.
 *
 * Reads booking configuration and nothing else — no branch, worktree or diff — so the page is the
 * same wherever it is asked from. It never fails over the bookings either: the operator reaches for
 * it when lost, and three-quarters of it does not depend on them. A resolution failure empties the
 * route to dashes and adds one line naming the problem rather than aborting.
 *
 * @param {string} cwd used only to resolve the bookings in force
 * @returns {string}
 */
export function renderHelp(cwd) {
  /** @type {Map<string, import('./bookings.js').Booking>} */
  let bookings;
  /** @type {string|null} */
  let problem = null;
  try {
    bookings = resolveBookings(cwd, { knownLegs: BOOKABLE_IDS });
  } catch (error) {
    bookings = new Map();
    problem = error.message.split('\n')[0];
  }

  const lines = [
    ...INTRO,
    ...routeLines(bookings),
    ...(problem === null ? [] : [`bookings could not be read: ${problem}`]),
    ...OUTRO,
  ];
  return `${lines.join('\n')}\n`;
}
