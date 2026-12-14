import { LEGS } from './legs.js';

/**
 * The repository fact a booking's `argument` names. Every value returns `null` when the repository
 * cannot supply it, and a null argument is omitted rather than interpolated empty — a command with
 * a blank argument is one the next session cannot run.
 *
 * A Map rather than an object literal, for the same reason `src/cli.js` uses one for subcommands: a
 * booking whose `argument` reads `constructor` would find a function on a plain object's prototype
 * and be called with the resolved state. `loadBookings` rejects that key today, so this is depth
 * rather than a live bug — but the renderer is also reachable with hand-built bookings from tests
 * and from `waybill bay`, and a lookup table should not depend on its only caller validating for
 * it.
 */
const ARGUMENT_SOURCES = new Map([
  ['change-id', (state) => state.changeId],
  ['branch', (state) => state.branch],
  ['none', () => null],
]);

/**
 * What a booking gets when it names no `argument`. It is the change id because that is what every
 * spec-driven command takes; the key exists for the targets that take something else — the cleanup
 * leg finishes a *branch* — and for the ones that take nothing at all.
 */
const DEFAULT_ARGUMENT = 'change-id';

const INDENT = '  ';

/**
 * The lines `commands/next.md` acts on rather than shows, each a literal the command file names —
 * the same contract as {@link renderSelect}'s heading. The CLI decides; the session only reacts, so
 * whether a leg is stale is answered by the code that resolved it, never by a model reading prose.
 *
 * `ENTER_BAY` carries the bay's absolute path for `EnterWorktree`, `RUN` the booking's own command
 * for the session to invoke there, and `NEXT_LEG` the leg a stale token should have named. `BRIEF`
 * names a leg whose brief is due and unwritten, and the path it would go to, so the session asks
 * before the conversation is cleared. `commands/bay.md` acts on `ENTER_BAY` and `BRIEF`:
 * `bay --markdown` asks to enter after cutting or finding a bay, and never prints `RUN` or
 * `NEXT_LEG`, since it is given no leg token.
 */
export const ENTER_BAY = 'ENTER BAY:';
export const RUN = 'RUN:';
export const NEXT_LEG = 'NEXT LEG:';
export const BRIEF = 'BRIEF:';

/** What joins the fields of a `RUN:` line's context suffix. */
const FIELD_SEPARATOR = ' · ';

/**
 * What the next leg's brief needs said about it, gathered from the bay by `briefContext`
 * (`src/brief.js`) so this module never has to look at a filesystem.
 *
 * @typedef {object} BriefContext
 * @property {string} leg
 * @property {string} path absolute path of the brief for `leg`
 * @property {boolean} exists
 * @property {string} bay
 * @property {string|null} ideationDir e.g. `docs/ideation/next-leg-brief`
 * @property {string[]} skipped
 * @property {string|null} after the leg that starts after this session
 */

/**
 * Where a markdown waybill is being read from, as far as the handover cares.
 *
 * @typedef {object} Route
 * @property {string|null} [bay] the docket's bay, when it has one. A transfer handover then ends in
 *   `/waybill:next <branch>/<leg>` instead of the raw command: `/clear` drops a session back to
 *   the main checkout, and only the portable line carries the way back into the bay.
 * @property {boolean} [enter] print {@link ENTER_BAY} — the session is not standing in this bay
 *   and asked for it: `next` given the docket by name, or `bay` having cut or found it
 * @property {string|null} [token] the leg the caller named, answered with {@link RUN} when it is
 *   the next leg and {@link NEXT_LEG} when it is not
 * @property {BriefContext|null} [context] set when the next leg takes a brief and the docket has a
 *   bay. Absent, the document is byte-identical to one rendered before briefs existed.
 */

/**
 * Where one docket stands, with no branch attached.
 *
 * `docketOpen` is checked before `leg`, not after: on the base branch `leg` still reads `bay`
 * (nothing stamps it done from history alone), and reporting a leg position the repository has no
 * business claiming is exactly the bug this state exists to stop.
 *
 * @param {import('./inference.js').Inference} state
 * @returns {string}
 */
function position(state) {
  if (!state.docketOpen) return 'no docket open';
  if (state.leg === null) return `all ${LEGS.length} legs complete`;
  return `leg ${state.index} of ${LEGS.length} (${state.leg})`;
}

/**
 * The same position with execute's task count folded into the parenthesis.
 *
 * The fleet gives each docket one line, so there is nowhere to hang the leg strip that carries
 * progress on the single-docket surfaces ({@link strip}). Folding it in here rather than widening
 * {@link position} is deliberate: {@link header} feeds every existing golden file, and progress
 * appearing on its first line would rewrite all of them.
 *
 * @param {import('./inference.js').Inference} state
 * @returns {string}
 */
function fleetPosition(state) {
  if (!state.docketOpen || state.leg === null || !state.progress) return position(state);
  const { done, total } = state.progress;
  return `leg ${state.index} of ${LEGS.length} (${state.leg}, ${done} of ${total} tasks)`;
}

/**
 * @param {import('./inference.js').Inference} state
 * @returns {string}
 */
function header(state) {
  return state.branch ? `${state.branch} · ${position(state)}` : position(state);
}

/**
 * The leg strip: a positional walk of {@link LEGS}, not a replay of `completed`. Work done out of
 * order leaves completed legs *after* the current one, and concatenating the two lists would print
 * them in an order the repository never went through.
 *
 * @param {import('./inference.js').Inference} state
 * @returns {string[]}
 */
function strip(state) {
  const completed = new Set(state.completed);
  const skipped = new Set(state.skipped);
  const lines = [];

  const ticks = LEGS.filter((leg) => completed.has(leg.id)).map((leg) => `✓ ${leg.id}`);
  if (ticks.length > 0) lines.push(`${INDENT}${ticks.join('  ')}`);

  if (state.leg !== null) {
    const progress = state.progress
      ? ` (${state.progress.done} of ${state.progress.total} tasks)`
      : '';
    lines.push(`${INDENT}▶ ${state.leg}${progress}`);
  }

  for (const leg of LEGS) {
    if (skipped.has(leg.id)) lines.push(`${INDENT}⚠ ${leg.id} (skipped)`);
  }
  return lines;
}

/**
 * Indent the booking body without leaving trailing whitespace on its blank lines — golden files
 * make every space load-bearing.
 *
 * @param {string} body
 * @returns {string[]}
 */
function waybillText(body) {
  const trimmed = body.trim();
  if (trimmed === '') return [];
  return ['', ...trimmed.split('\n').map((line) => (line === '' ? '' : `${INDENT}${line}`))];
}

/**
 * The handover as the commands the operator pastes, in the order they paste them — the one place
 * both renderings learn which commands a leg needs, so a plain and a markdown waybill cannot come
 * to disagree about whether `/effort` is due.
 *
 * Each command is its own entry because each has to be its own paste: the host submits a
 * multi-line paste as one input, so `/model` would take every line after it as its argument.
 *
 * @param {import('./bookings.js').Booking} booking
 * @param {import('./inference.js').Inference} state
 * @param {string|null} [bay] the docket's bay; a transfer handover then names `/waybill:next` in
 *   place of the raw command (see {@link Route})
 * @returns {{ prose: string|null, commands: string[], command: string, wrapped: boolean }} `prose`
 *   is a `handover` value that is neither `transfer` nor `through`, rendered verbatim rather than
 *   dropped, so a booking can ask for something Waybill never anticipated and still be obeyed;
 *   `command` is the booking's own command and argument, whatever the last pasted line became;
 *   `wrapped` says the last line became `/waybill:next` instead, so a renderer that wants to name
 *   the leg's own command asks here rather than working the condition out a second time
 */
function handoverCommands(booking, state, bay = null) {
  // The argument is dropped whenever the repository cannot supply it — `changeId` is null until a
  // change exists on disk, and the whole point of the specify leg is that it does not yet. Omitting
  // it is the only honest option: an empty one would hand the next session a command it cannot run.
  const source =
    ARGUMENT_SOURCES.get(booking.argument ?? DEFAULT_ARGUMENT) ??
    ARGUMENT_SOURCES.get(DEFAULT_ARGUMENT);
  const argument = source(state);
  const command = argument ? `${booking.command} ${argument}` : booking.command;

  const known = booking.handover === 'transfer' || booking.handover === 'through';
  const transfer = booking.handover === 'transfer';
  // Only a transfer strands the session outside the bay; a through leg's session never leaves.
  const wrapped = Boolean(transfer && bay);
  return {
    prose: known ? null : (booking.handover ?? null),
    commands: [
      ...(transfer ? ['/clear'] : []),
      `/model ${booking.model}`,
      // Only what the booking declares. A default effort would be a choice nobody made, attributed
      // to a booking that never made it.
      ...(booking.effort ? [`/effort ${booking.effort}`] : []),
      wrapped ? `/waybill:next ${state.branch}/${state.leg}` : command,
    ],
    command,
    wrapped,
  };
}

/**
 * @param {import('./inference.js').Inference} state
 * @returns {string[]}
 */
function nextBlock(state) {
  if (state.leg === null) {
    return ['NEXT:', `${INDENT}nothing to hand off — every leg is complete`];
  }

  const booking = state.booking;
  if (!booking) {
    return [
      'NEXT:',
      `${INDENT}no booking is bound to the ${state.leg} leg`,
      `${INDENT}└ add one under bookings/ to give this leg a waybill`,
    ];
  }

  // Unindented, unlike every other line in the block: a line is copied whole, and a leading indent
  // would ride along into the paste.
  const { prose, commands } = handoverCommands(booking, state);
  return [
    'NEXT:',
    ...(prose === null ? [] : [`${INDENT}${prose}`]),
    ...commands,
    ...waybillText(booking.body),
  ];
}

/**
 * Everything both surfaces say about the repository, appended to whatever `sections` they lead
 * with. The inspection findings and the warnings are facts about where the docket stands, not about
 * the handover, so `waybill status` reports them exactly as `waybill next` does.
 *
 * Takes a plain warnings list rather than an `Inference`, because the fleet surfaces have N of them
 * and no single state to read `warnings` off — and because a synthetic `Inference` fabricated just
 * to reach this block would be a state no repository is in.
 *
 * @param {string[]} sections
 * @param {string[]} warnings raised while resolving, already attributed where there is more than
 *   one docket to attribute them to
 * @param {import('./inspection.js').Inspection} inspection
 * @returns {string} ends with exactly one newline
 */
function withFindings(sections, warnings, inspection) {
  if (inspection.ignored.length > 0) {
    sections.push(
      [
        'IGNORED BY GIT:',
        ...inspection.ignored.map(
          (query) => `${INDENT}⚠ ${query} — papers written here will never be committed`,
        ),
      ].join('\n'),
    );
  }

  // Last, and never suppressed: a leg that silently repeats forever is the worst failure this tool
  // has, and the warning naming the booking is the only thing that explains it.
  const all = [...warnings, ...(inspection.warnings ?? [])];
  if (all.length > 0) {
    sections.push(['WARNINGS:', ...all.map((text) => `${INDENT}⚠ ${text}`)].join('\n'));
  }

  return `${sections.join('\n\n')}\n`;
}

/**
 * The one shell command Waybill ever names, in the one shape both surfaces that name it use.
 *
 * A tool-invoked shell cannot change the operator's directory, so the move has to be theirs to
 * make — and `waybill bay` and a trunk-resolved `waybill next` both have to ask for it. Two call
 * sites building the line themselves would eventually print two shapes of the same instruction.
 *
 * `alreadyThere` is passed rather than observed: answering it means resolving symlinks, and a
 * renderer that touched the filesystem could not be golden-tested. `isInside` (`src/bay.js`) is
 * what the CLI asks.
 *
 * @param {string} target absolute path to the bay
 * @param {boolean} [alreadyThere] whether the operator is standing in it already
 * @returns {string[]} the one line, or none at all
 */
export function cdLines(target, alreadyThere = false) {
  return alreadyThere ? [] : [`${INDENT}${cdCommand(target)}`];
}

/**
 * The same instruction bare, for the markdown rendering, where the indent would ride along into the
 * paste. {@link cdLines} is built on it so the two shapes differ by the indent and nothing else.
 *
 * @param {string} target absolute path to the bay
 * @returns {string}
 */
export function cdCommand(target) {
  return `cd ${target}`;
}

/**
 * The whole product in one string: where this repository stands, and what the next session runs.
 *
 * Pure by design — no filesystem, no subprocess, no clock. `waybill bay` prints this same block
 * after creating a bay, and a renderer that went looking for its own inputs could not be reused
 * there.
 *
 * @param {import('./inference.js').Inference} state
 * @param {import('./inspection.js').Inspection} [inspection]
 * @param {string[]} [cd] the {@link cdLines} instruction, when the docket was resolved from outside
 *   its own bay. Empty — the default, and what {@link cdLines} returns for an operator already
 *   there — leaves the block out entirely rather than printing an empty heading.
 * @returns {string} ends with exactly one newline
 */
export function renderWaybill(state, inspection = { ignored: [], warnings: [] }, cd = []) {
  // No docket open means no leg walk to show a checklist of — the strip would otherwise print
  // `▶ bay` for a leg the repository was never actually working.
  const where = [header(state), ...(state.docketOpen ? strip(state) : [])].join('\n');
  // Before NEXT, not after: the order is the instruction. Move the shell first, then hand the
  // session over — a `/clear` acted on from the wrong directory answers for the wrong docket.
  const bay = cd.length > 0 ? [['IN BAY:', ...cd].join('\n')] : [];
  return withFindings([where, ...bay, nextBlock(state).join('\n')], state.warnings, inspection);
}

/**
 * @param {string[]} lines
 * @param {string} [info] the fence's info string
 * @returns {string}
 */
function fence(lines, info = '') {
  return ['```' + info, ...lines, '```'].join('\n');
}

/**
 * The NEXT section in markdown: one fence per command, so a chat client gives each its own copy
 * button and no paste ever carries two commands.
 *
 * @param {import('./inference.js').Inference} state
 * @param {string|null} bay
 * @returns {string[]} paragraphs, to be joined with a blank line
 */
function nextMarkdown(state, bay) {
  if (state.leg === null) return ['**NEXT** — nothing to hand off — every leg is complete'];

  const booking = state.booking;
  if (!booking) {
    return [
      `**NEXT** — no booking is bound to the ${state.leg} leg — ` +
        'add one under bookings/ to give this leg a waybill',
    ];
  }

  // The body comes after every command fence, so a body carrying a fence of its own cannot break
  // the pairing of the fences the operator actually copies. The annotation sits there for the same
  // reason, and is prose rather than a fence on purpose: the header above says to paste each block
  // in order, so a fence would read as a fifth step and run the leg a second time.
  const { prose, commands, command, wrapped } = handoverCommands(booking, state, bay);
  const body = booking.body.trim();
  return [
    '**NEXT** — paste each block on its own, in order:',
    ...(prose === null ? [] : [prose]),
    ...commands.map((line) => fence([line])),
    // What the wrapper above will run, which is otherwise the one part of a booking the handover
    // does not show. `RUN:` would name it too, but commands/next.md tells a session to invoke any
    // line carrying that key — a pasted handover would start the leg unasked.
    ...(wrapped ? [`→ runs \`${command}\``] : []),
    ...(body === '' ? [] : [body]),
  ];
}

/**
 * The keyed lines a {@link Route} asks for, in the order the session acts on them: move first, then
 * run — a command invoked before the move answers for the wrong checkout.
 *
 * A token on a docket with nothing left to hand off, or on a leg with no booking bound, earns no
 * line at all: there is no next leg to name and no command to run, and the waybill below already
 * says which.
 *
 * A {@link BriefContext} adds one of two things and never both. With no token — a display run — an
 * unwritten brief earns {@link BRIEF}, so the session still holding the conversation is asked to
 * write it. With the token naming the next leg, `RUN` gains {@link runContext}.
 *
 * @param {import('./inference.js').Inference} state
 * @param {Route} route
 * @returns {string[]}
 */
function keyedLines(state, route) {
  const lines = route.enter && route.bay ? [`${ENTER_BAY} ${route.bay}`] : [];
  const context = route.context ?? null;
  if (!route.token) {
    return context && !context.exists ? [...lines, `${BRIEF} ${context.leg} ${context.path}`] : lines;
  }
  if (state.leg === null || !state.booking) return lines;
  if (route.token !== state.leg) return [...lines, `${NEXT_LEG} ${state.leg}`];
  const { command } = handoverCommands(state.booking, state);
  return [...lines, `${RUN} ${command}${context ? ` ${runContext(state, context)}` : ''}`];
}

/**
 * What a brief-taking leg's command is handed after its own argument: the brief, then the facts
 * Waybill inferred, so the new session need neither rediscover them nor trust a model's retelling.
 *
 * One line, always. `commands/next.md` acts on keyed lines one at a time, so a newline anywhere in
 * here would cut the command's argument short — and a path is the operator's to name.
 *
 * @param {import('./inference.js').Inference} state
 * @param {BriefContext} context
 * @returns {string}
 */
function runContext(state, context) {
  return [
    context.exists ? `Brief: ${context.path} (read first)` : 'Brief: none written',
    `branch ${state.branch}`,
    `bay ${context.bay}`,
    ...(context.ideationDir ? [`ideation ${context.ideationDir}`] : []),
    ...(context.skipped.length > 0 ? [`skipped ${context.skipped.join(',')}`] : []),
    ...(context.after ? [`next after this session: ${context.after}`] : []),
  ]
    .join(FIELD_SEPARATOR)
    .replace(/\s*[\r\n]+\s*/g, ' ');
}

/**
 * The same waybill as {@link renderWaybill}, as markdown for a chat client: `/waybill:next` and
 * `/waybill:bay` ask for it and echo it verbatim, so the fences come from here, where a golden file
 * pins them, rather than from a session reformatting plain text.
 *
 * A renderer of its own rather than a flag on {@link renderWaybill}: the two share almost no
 * formatting, and a branch on every line of the functions behind `status` and the fleet is how one
 * of those surfaces would change without anyone asking it to. The findings are formatted here for
 * the same reason, in the same text and order as {@link withFindings}.
 *
 * Pure, like {@link renderWaybill}.
 *
 * No `cd` in any shape: a session cannot act on one. What moves it is {@link ENTER_BAY}, which
 * `next` and `bay` both ask for, or the handover's `/waybill:next` line in the session after.
 * {@link renderWaybill} keeps the `cd` for the shell.
 *
 * @param {import('./inference.js').Inference} state
 * @param {import('./inspection.js').Inspection} [inspection]
 * @param {Route} [route]
 * @returns {string} ends with exactly one newline
 */
export function renderWaybillMarkdown(state, inspection = { ignored: [], warnings: [] }, route = {}) {
  const sections = [
    ...keyedLines(state, route),
    // A text fence, because markdown would fold the strip's single line breaks into one paragraph
    // and drop its indent.
    fence([header(state), ...(state.docketOpen ? strip(state) : [])], 'text'),
    ...nextMarkdown(state, route.bay ?? null),
  ];

  if (inspection.ignored.length > 0) {
    sections.push(
      '**IGNORED BY GIT**',
      inspection.ignored
        .map((query) => `- ⚠ ${query} — papers written here will never be committed`)
        .join('\n'),
    );
  }

  const warnings = [...state.warnings, ...(inspection.warnings ?? [])];
  if (warnings.length > 0) {
    sections.push('**WARNINGS**', warnings.map((text) => `- ⚠ ${text}`).join('\n'));
  }

  return `${sections.join('\n\n')}\n`;
}

/**
 * Where the docket stands, without a waybill, for `waybill status`.
 *
 * The NEXT block is the one thing left out, and leaving it out is the point: re-issuing an
 * instruction to an operator who has already acted on it invites it to be run twice. Sharing
 * {@link withFindings} with {@link renderWaybill} is what keeps the two surfaces from disagreeing
 * about where the same repository stands.
 *
 * @param {import('./inference.js').Inference} state
 * @param {import('./inspection.js').Inspection} [inspection]
 * @returns {string} ends with exactly one newline
 */
export function renderPosition(state, inspection = { ignored: [], warnings: [] }) {
  const where = [header(state), ...(state.docketOpen ? strip(state) : [])].join('\n');
  return withFindings([where], state.warnings, inspection);
}

/**
 * How many efforts are in flight, in the plural the repository actually is.
 *
 * Deliberately not {@link header}'s `no docket open`, which is one character away and means the
 * opposite thing: that is one branch carrying no docket, this is a repository with nothing open on
 * any branch.
 *
 * @param {string} branch the trunk's own branch — the fleet is a fact about the repository, and it
 *   is named the same way a docket is
 * @param {import('./fleet.js').Docket[]} dockets
 * @returns {string}
 */
function fleetHeader(branch, dockets) {
  const count = dockets.length === 0 ? 'no' : String(dockets.length);
  return `${branch} · ${count} ${dockets.length === 1 ? 'docket' : 'dockets'} open`;
}

/**
 * One line per docket under an all-caps heading, the position column padded to the longest branch
 * so a reader scans down the legs rather than hunting for them.
 *
 * @param {string} heading
 * @param {import('./fleet.js').Docket[]} dockets
 * @returns {string}
 */
function docketBlock(heading, dockets) {
  const width = Math.max(...dockets.map((docket) => docket.branch.length));
  return [
    heading,
    ...dockets.map(
      (docket) => `${INDENT}${docket.branch.padEnd(width)} · ${fleetPosition(docket.state)}`,
    ),
  ].join('\n');
}

/**
 * Every warning raised resolving the fleet, each prefixed with the branch it came from.
 *
 * Unattributed, a docket that cannot read its own diff reads as a fault in the repository at
 * large — and the operator has no way to tell which working tree to go and look at.
 *
 * @param {import('./fleet.js').Docket[]} dockets
 * @returns {string[]}
 */
function fleetWarnings(dockets) {
  return dockets.flatMap((docket) =>
    docket.state.warnings.map((text) => `${docket.branch}: ${text}`),
  );
}

/**
 * Every effort in flight, for `waybill status` run on the trunk.
 *
 * No waybill: `status` answers where things stand and nothing else, and there is no single next
 * leg to hand off when there is more than one docket.
 *
 * @param {string} branch
 * @param {import('./fleet.js').Docket[]} dockets in the order `fleet()` returned them, which is
 *   deterministic for a given set of bays
 * @param {import('./inspection.js').Inspection} [inspection]
 * @returns {string} ends with exactly one newline
 */
export function renderFleet(branch, dockets, inspection = { ignored: [], warnings: [] }) {
  // An empty fleet gets the header alone. A `DOCKETS:` heading over nothing would read as a list
  // that failed to render rather than a repository with nothing open.
  const listing = dockets.length > 0 ? [docketBlock('DOCKETS:', dockets)] : [];
  return withFindings([fleetHeader(branch, dockets), ...listing], fleetWarnings(dockets), inspection);
}

/**
 * The same fleet, asked to choose from, for `waybill next` on a trunk with more than one docket.
 *
 * `SELECT A DOCKET:` is an exact literal rather than prose: `commands/next.md` keys its one
 * exception to the verbatim rule on finding it, so rewording the heading silently turns the
 * selection prompt off.
 *
 * The command to re-run belongs to this block, blank line and all, rather than being a section of
 * its own — {@link withFindings} joins sections with a blank line and appends its findings after
 * them, so a separate section would let `WARNINGS:` sort in between the list and the instruction.
 *
 * @param {string} branch
 * @param {import('./fleet.js').Docket[]} dockets
 * @param {import('./inspection.js').Inspection} [inspection]
 * @returns {string} ends with exactly one newline
 */
export function renderSelect(branch, dockets, inspection = { ignored: [], warnings: [] }) {
  const choice = `${docketBlock('SELECT A DOCKET:', dockets)}\n\n${INDENT}waybill next <branch>`;
  return withFindings([fleetHeader(branch, dockets), choice], fleetWarnings(dockets), inspection);
}

/**
 * What one menu row says about its branch: whether `bay` would cut something or merely point at
 * what is there, and — when a terminal signal moved it up the list — which one, so a row that
 * jumped ahead of git's order is never unexplained.
 *
 * @param {import('./picker.js').BranchRow} row
 * @returns {string}
 */
function branchStatus(row) {
  const status = row.isNew ? 'new' : row.remote ? 'remote' : row.bay === null ? 'no bay' : `bay at ${row.bay}`;
  return row.reason === null ? status : `${status} · ${row.reason}`;
}

/**
 * The branches `waybill bay` could be pointed at, for `waybill bay --list`.
 *
 * `SELECT A BRANCH:` is an exact literal for the reason `SELECT A DOCKET:` is one: `commands/bay.md`
 * keys its menu on finding it. The empty answer is keyed on too — `no branches besides` — and gets
 * one line with no heading, since a heading over nothing reads as a list that failed to render.
 *
 * No findings and no warnings: this lists branches, and nothing has been resolved for any of them
 * that could have raised one. The rows arrive already ordered by `rankBranches` (`src/picker.js`),
 * so the renderer stays pure and the ranking stays testable without a terminal.
 *
 * @param {string} base the trunk, named in the empty answer so it is clear what was left out
 * @param {import('./picker.js').BranchRow[]} rows
 * @returns {string} ends with exactly one newline
 */
export function renderBaySelect(base, rows) {
  if (rows.length === 0) return `no branches besides ${base} — name one with \`waybill bay <branch>\`\n`;

  const width = Math.max(...rows.map((row) => row.branch.length));
  return [
    'SELECT A BRANCH:',
    ...rows.map((row) => `${INDENT}${row.branch.padEnd(width)} · ${branchStatus(row)}`),
    '',
    `${INDENT}waybill bay <branch>`,
    '',
  ].join('\n');
}
