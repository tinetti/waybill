import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { BOOKABLE_IDS, LEGS, OFF_ROUTE_BOOKINGS } from './legs.js';
import {
  cdLines,
  renderBaySelect,
  renderFleet,
  renderPosition,
  renderSelect,
  renderWaybill,
  renderWaybillMarkdown,
} from './waybill.js';
import { resolveLeg } from './inference.js';
import { fleet } from './fleet.js';
import { scanFleet } from './scan.js';
import { renderFleetDashboard } from './fleet-dash.js';
import { runLive } from './live.js';
import { paperPaths, checkIgnored } from './inspection.js';
import { resolveBookings } from './bookings.js';
import { briefContext, briefTarget, ensureHandoff } from './brief.js';
import { checkoutRoot, defaultBranch, inBay, isValidBranch, mainCheckout, superprojectRoot } from './repo.js';
import { BayError, isInside, openBay } from './bay.js';
import { renderHelp } from './help.js';
import { renderDoctor, runChecks } from './doctor.js';
import { bayCandidates, rankBranches } from './picker.js';
import { gatherSignals } from './signals.js';

/**
 * @typedef {{out:(text:string)=>void, err:(text:string)=>void,
 *            signals:()=>import('./signals.js').Signals,
 *            isTTY:boolean, now:()=>number, stdin:NodeJS.ReadStream}} Io
 *   Everything outside this process that a command may read, in one injectable bag, so a test can
 *   replace any of it without touching the real terminal.
 *
 *   `signals` is a thunk rather than a value so the terminal is only read by the one command that
 *   ranks by it — every other verb would otherwise pay a tmux round-trip for nothing.
 *
 *   `isTTY`, `now` and `stdin` are the fleet view's seam. `now` is here rather than inside the
 *   renderer because the renderer is pure: ages are a function of a clock the caller supplies, so a
 *   golden file of a frame is stable overnight. `isTTY` and `stdin` are read by the live mode; the
 *   one-shot path only needs to know that it is not one.
 */

const USAGE = [
  'Usage: waybill <command> [options]',
  '',
  'Commands:',
  // Route-table order rather than alphabetical, matching the order an effort actually goes through:
  // begin it, cut its bay, ask what comes next, ask where it stands.
  '  new             Begin an effort: the off-route brainstorm, then a bay handoff',
  '  bay <branch>    Create the branch and its bay, then hand off the next leg',
  '  next [<branch>] Where this docket stands, and the waybill for the next leg',
  '  status          Where this docket stands, without the waybill',
  // One column wider than the rest, rather than re-spacing rows `tests/help.test.js` pins verbatim.
  '  brief [<branch>] Where the next leg\'s brief goes, and what it should say',
  '  fleet           Every open docket in every repository at or below here',
  '  doctor          Can this machine run the route: every prerequisite, with its fix',
  '  help            This page: the route, the words, and the verbs',
  '',
  'Options:',
  '  --json            Print the raw resolved state instead of the waybill (`next` only)',
  '  --markdown        Fence each handover command for pasting (`next`, `bay`)',
  '  --list            List the branches a bay could be cut or reopened for, and change',
  '                    nothing (`bay` only, and instead of a branch name)',
  '  --bay-dir <path>  Where bays are created (`bay` only); overrides WAYBILL_BAY_DIR and',
  '                    `git config waybill.baydir`. Relative paths resolve against the main',
  '                    checkout; the default is .claude/worktrees',
  '  --depth <n>       How many directory levels below here to search for repositories',
  '                    (`fleet` only, and only when it walks); the default is 4',
  '  --help            Print this message',
].join('\n');

/**
 * Options `next` accepts. Anything else is rejected rather than ignored: `--jsonn` silently
 * printing the human waybill would be misparsed by the very script `--json` exists for.
 */
const NEXT_FLAGS = new Set(['--json', '--markdown']);

/**
 * The repository every subcommand answers for, or `null` once the operator has been told there is
 * none.
 *
 * `resolveLeg` deliberately never throws outside a repository — it returns a plausible-looking
 * `bay` leg plus a warning — so the no-git case has to be caught before it, not around it. The
 * submodule redirect is applied first so the inspection, the resolved state, and any bay created
 * here all answer for one repository.
 *
 * @param {string} cwd
 * @param {{err:(text:string)=>void}} io
 * @returns {string|null} absolute path to the working tree root
 */
function repoRoot(cwd, io) {
  const root = checkoutRoot(superprojectRoot(cwd) ?? cwd);
  if (root === null) {
    io.err(
      `waybill: ${cwd} is not inside a git repository — run waybill from a repository checkout\n`,
    );
    return null;
  }
  return root;
}

/** The ids a booking may be declared for, resolved once per command rather than per lookup. */
const KNOWN_LEGS = { knownLegs: BOOKABLE_IDS };

/**
 * The route's own ids, which is a narrower set than {@link KNOWN_LEGS}: an off-route booking is
 * loadable but is not a position, so `<branch>/brainstorm` is a branch name, not a leg token.
 */
const LEG_IDS = LEGS.map((leg) => leg.id);

/**
 * The booking `waybill new` hands off, named through {@link OFF_ROUTE_BOOKINGS} rather than as a
 * bare string so the id lives in exactly one place — the reason `BOOKABLE_IDS` is derived there too.
 */
const BRAINSTORM = OFF_ROUTE_BOOKINGS[0];

/**
 * Split `next`'s argument into the branch and the leg a pasted `/waybill:next <branch>/<leg>` names.
 *
 * The whole string is tried as a branch first, so a branch whose last segment happens to be a leg
 * id — `fix/specify` — is still that branch. There is never a real collision to break: git refuses
 * `feat/foo` and `feat/foo/execute` as branches of one repository, so at most one reading names a
 * bay. A trailing segment that is not a leg id stays part of the branch, and the miss then names
 * the whole string, which is what the operator typed.
 *
 * @param {string} arg
 * @param {string[]} branches the fleet's branches
 * @param {string[]} legIds
 * @returns {{branch: string, token: string|null}}
 */
export function parseTarget(arg, branches, legIds) {
  if (branches.includes(arg)) return { branch: arg, token: null };
  const cut = arg.lastIndexOf('/');
  const suffix = arg.slice(cut + 1);
  if (cut > 0 && legIds.includes(suffix)) return { branch: arg.slice(0, cut), token: suffix };
  return { branch: arg, token: null };
}

/**
 * What to call the tree the operator is standing in when it carries no docket.
 *
 * A detached HEAD has no branch, and it reads as the trunk here because `docketOpen` is false —
 * so without this the fleet header would interpolate `null` and claim `null · 2 dockets open`.
 *
 * @param {import('./inference.js').Inference} state
 * @returns {string}
 */
function trunkName(state) {
  return state.branch ?? 'detached HEAD';
}

/**
 * One docket's waybill, issued from outside its own bay.
 *
 * Both the bookings and the leg are resolved from the *bay*, not from the operator's tree, for the
 * reason `bay` re-resolves too (`src/cli.js:179`): a bay carries its own `.waybill/bookings`
 * overlay, and answering from the trunk would quietly hand back a waybill the docket never booked.
 * The `cd` line goes through the renderer's own block rather than a heading of this command's, so
 * it and `bay` cannot print two shapes of the same instruction.
 *
 * Markdown carries no `cd`: its handover ends in `/waybill:next`, which moves a session itself. It
 * asks to enter the bay only when the docket was *named* — a plain `/waybill:next` from the trunk
 * is a question about where things stand, and answering it must not move anyone. (`bay` asks too,
 * on its own terms: cutting or finding a bay is a request to stand in it.)
 *
 * @param {import('./fleet.js').Docket} docket
 * @param {string} cwd where the operator actually is
 * @param {boolean} json
 * @param {boolean} markdown
 * @param {{out:(text:string)=>void}} io
 * @param {{named?: boolean, token?: string|null}} [target] how the docket was asked for
 * @returns {number} exit code
 */
function issueWaybill(docket, cwd, json, markdown, io, target = {}) {
  const bookings = resolveBookings(docket.path, KNOWN_LEGS);
  const state = resolveLeg(docket.path, bookings);

  if (json) {
    io.out(`${JSON.stringify(state, null, 2)}\n`);
    return 0;
  }

  const inspection = checkIgnored(docket.path, paperPaths(bookings));
  const alreadyThere = isInside(docket.path, cwd);
  if (!markdown) {
    io.out(renderWaybill(state, inspection, cdLines(docket.path, alreadyThere)));
    return 0;
  }

  const token = target.token ?? null;
  // Never into a bay the cleanup leg is about to remove: the session would be left standing in a
  // directory that no longer exists, and cleanup runs from anywhere by branch name anyway.
  const enter = Boolean(target.named) && !alreadyThere && token !== 'cleanup';
  const context = briefContext(docket.path, state);
  io.out(renderWaybillMarkdown(state, inspection, { bay: docket.path, enter, token, context }));
  return 0;
}

/**
 * The answer when no waybill could be issued: one line naming the way forward, and exit 2.
 *
 * On **stdout**, against this file's habit of putting every exit-2 message on stderr: a message
 * telling the operator how to proceed is an answer about the repository, and belongs in the stream
 * a terminal caller reads. (The `` ! `` invocation in `commands/next.md` folds stderr in with
 * `2>&1`, so the session no longer depends on this.) Argument parse errors keep stderr: those are
 * the CLI's own complaint, not an answer about the repository.
 *
 * `--json` keeps the fleet alongside the message rather than dropping to a bare error, because
 * that array is why `status` needs no machine-readable surface of its own.
 *
 * @param {string} message without the `waybill: ` prefix
 * @param {import('./fleet.js').Docket[]} dockets what the caller could name instead
 * @param {boolean} json
 * @param {{out:(text:string)=>void}} io
 * @returns {number} exit code
 */
function noWaybill(message, dockets, json, io) {
  if (json) {
    const payload = {
      error: message,
      // A projection rather than the whole inference: this is a menu, and the state a caller acts
      // on comes back in full from the `next <branch>` that follows.
      dockets: dockets.map((docket) => ({
        branch: docket.branch,
        path: docket.path,
        leg: docket.state.leg,
        index: docket.state.index,
      })),
    };
    io.out(`${JSON.stringify(payload, null, 2)}\n`);
  } else {
    io.out(`waybill: ${message}\n`);
  }
  return 2;
}

/**
 * `waybill next [<branch>]` — resolve one docket, check the paper paths, print one waybill.
 *
 * **Exit 0 if and only if exactly one waybill was issued.** No docket to report on and more than
 * one to choose between are both "no waybill", so both exit 2 and a caller has one condition to
 * test rather than three. Inside a bay the question is unambiguous and the answer is unchanged;
 * on the trunk it is the fleet that decides, because the trunk itself carries no docket.
 *
 * @param {string} cwd
 * @param {string[]} args
 * @param {{out:(text:string)=>void, err:(text:string)=>void}} io
 * @returns {number} exit code
 */
function next(cwd, args, io) {
  /** @type {string[]} */
  const positional = [];
  for (const arg of args) {
    // `--help` is answered by `run` before dispatch, so no option here is one we know.
    if (arg.startsWith('-')) {
      if (NEXT_FLAGS.has(arg)) continue;
      io.err(`waybill: unknown option \`${arg}\` for \`next\`\n${USAGE}\n`);
      return 2;
    }
    positional.push(arg);
  }

  // Before the repository is looked up, so the operator hears about their actual mistake wherever
  // they typed it rather than being told they are not in a checkout.
  const json = args.includes('--json');
  const markdown = args.includes('--markdown');
  if (json && markdown) {
    io.err(`waybill: \`--json\` and \`--markdown\` cannot be combined\n${USAGE}\n`);
    return 2;
  }

  const [named, ...extra] = positional;
  if (extra.length > 0) {
    io.err(`waybill: \`next\` takes at most one branch name\n${USAGE}\n`);
    return 2;
  }

  const root = repoRoot(cwd, io);
  if (root === null) return 2;

  const bookings = resolveBookings(cwd, KNOWN_LEGS);

  // A named branch is answered the same way from anywhere — the trunk, or another bay — so it is
  // resolved before the docket question is even asked. The bay is found in the enumerated fleet
  // rather than derived from the branch name: `bay` honours `--bay-dir` and the environment, and a
  // worktree git knows about is a docket wherever it happens to live on disk.
  if (named !== undefined) {
    const dockets = fleet(root, bookings);
    const { branch, token } = parseTarget(
      named,
      dockets.map((candidate) => candidate.branch),
      LEG_IDS,
    );
    const docket = dockets.find((candidate) => candidate.branch === branch);
    if (docket === undefined) {
      const remedy = `no bay for ${branch} — cut one with \`waybill bay ${branch}\``;
      return noWaybill(remedy, dockets, json, io);
    }
    return issueWaybill(docket, cwd, json, markdown, io, { named: true, token });
  }

  const state = resolveLeg(cwd, bookings);

  if (!state.docketOpen) {
    // `root` rather than `cwd`, so a submodule's own worktrees are not enumerated for a question
    // `repoRoot` has already redirected to the superproject.
    const dockets = fleet(root, bookings);
    if (dockets.length === 0) {
      return noWaybill('no dockets open — begin one with `waybill new`', dockets, json, io);
    }
    if (dockets.length === 1) return issueWaybill(dockets[0], cwd, json, markdown, io);
    if (json) {
      const remedy = 'more than one docket open — name one with `waybill next <branch>`';
      return noWaybill(remedy, dockets, json, io);
    }
    io.out(renderSelect(trunkName(state), dockets, checkIgnored(root, paperPaths(bookings))));
    return 2;
  }

  if (json) {
    io.out(`${JSON.stringify(state, null, 2)}\n`);
    return 0;
  }

  const inspection = checkIgnored(root, paperPaths(bookings));
  // `inBay` rather than `docketOpen`: a feature branch checked out in the main checkout carries a
  // docket too, but no bay a pasted `/waybill:next <branch>/<leg>` could find its way back into.
  // The brief follows the bay for the same reason: with no bay there is nowhere to keep one.
  if (markdown) {
    const route = inBay(cwd) ? { bay: root, context: briefContext(root, state) } : {};
    io.out(renderWaybillMarkdown(state, inspection, route));
    return 0;
  }
  io.out(renderWaybill(state, inspection));
  return 0;
}

/**
 * `waybill brief [<branch>]` — where the brief for this docket's next leg goes, and what it should
 * say. It writes no brief: only the session still holding the conversation can, and this is the
 * part of the job that needs no model — the path, the target, and the directory that keeps the
 * file out of git.
 *
 * Resolved like `next`, because the flagship caller is the brainstorm session, still standing on
 * the trunk after `/waybill:bay`. Unlike `next` it never prints the selection menu: every session
 * caller got its branch from a `BRIEF:` or `RUN:` line, so a menu would be a prompt nobody should
 * reach, and several dockets with none named is one line and exit 2 instead.
 *
 * **Exit 0 for both `NOTHING TO BRIEF:` answers.** `/waybill:next` asks after every run-mode leg,
 * so a leg that takes no brief is the ordinary case rather than a failure, and the `` ! ``
 * invocation would mark a non-zero exit as one.
 *
 * A `<branch>/<leg>` argument is accepted and its leg ignored — the leg briefed is always the next
 * one, as the bay reports it now. Bookings and leg are resolved from the bay, as
 * {@link issueWaybill} does, so an overlay is honoured.
 *
 * @param {string} cwd
 * @param {string[]} args
 * @param {{out:(text:string)=>void, err:(text:string)=>void}} io
 * @returns {number} exit code
 */
function brief(cwd, args, io) {
  // `--help` is answered by `run` before dispatch, so no option here is one we know.
  const option = args.find((arg) => arg.startsWith('-'));
  if (option !== undefined) {
    io.err(`waybill: unknown option \`${option}\` for \`brief\`\n${USAGE}\n`);
    return 2;
  }
  const [named, ...extra] = args;
  if (extra.length > 0) {
    io.err(`waybill: \`brief\` takes at most one branch name\n${USAGE}\n`);
    return 2;
  }

  const root = repoRoot(cwd, io);
  if (root === null) return 2;

  const here = resolveBookings(cwd, KNOWN_LEGS);
  const noBay = (branch) => `no bay for ${branch} — cut one with \`waybill bay ${branch}\``;

  /** @type {string} */
  let bay;
  if (named !== undefined) {
    const dockets = fleet(root, here);
    const { branch } = parseTarget(
      named,
      dockets.map((candidate) => candidate.branch),
      LEG_IDS,
    );
    const docket = dockets.find((candidate) => candidate.branch === branch);
    if (docket === undefined) return noWaybill(noBay(branch), dockets, false, io);
    bay = docket.path;
  } else {
    const standing = resolveLeg(cwd, here);
    if (standing.docketOpen) {
      // A feature branch in the main checkout carries a docket and no bay — see `next`.
      if (!inBay(cwd)) return noWaybill(noBay(standing.branch), [], false, io);
      bay = root;
    } else {
      const dockets = fleet(root, here);
      if (dockets.length === 0) {
        return noWaybill('no dockets open — begin one with `waybill new`', dockets, false, io);
      }
      if (dockets.length > 1) {
        const remedy = 'more than one docket open — name one with `waybill brief <branch>`';
        return noWaybill(remedy, dockets, false, io);
      }
      bay = dockets[0].path;
    }
  }

  const bookings = resolveBookings(bay, KNOWN_LEGS);
  const state = resolveLeg(bay, bookings);
  if (state.leg === null) {
    io.out('NOTHING TO BRIEF: every leg is complete\n');
    return 0;
  }
  const leg = briefTarget(state);
  if (leg === null) {
    io.out(`NOTHING TO BRIEF: ${state.leg} takes no brief\n`);
    return 0;
  }

  // Only now, so a bay whose legs never take a brief never grows the directory.
  const target = ensureHandoff(bay, leg);
  io.out(`BRIEF FOR: ${leg}\nWRITE TO: ${target}\nGUIDANCE: ${state.booking.brief}\n`);
  return 0;
}

/**
 * `waybill status` — the same last stamp `next` reports, with the handover left out.
 *
 * On the trunk that is the fleet: every docket in flight, each one's warnings attributed to the
 * branch they came from. Deliberately takes no options at all, `--json` included. `next --json`
 * already prints the whole resolved state and the fleet beside it, and a second machine-readable
 * surface would be a second thing to keep in step with a shape that has no reason to differ.
 *
 * @param {string} cwd
 * @param {string[]} args
 * @param {{out:(text:string)=>void, err:(text:string)=>void}} io
 * @returns {number} exit code
 */
function status(cwd, args, io) {
  // `--help` is answered by `run` before dispatch, so no argument reaching here is one we know.
  if (args.length > 0) {
    io.err(`waybill: unknown option \`${args[0]}\` for \`status\`\n${USAGE}\n`);
    return 2;
  }

  const root = repoRoot(cwd, io);
  if (root === null) return 2;

  const bookings = resolveBookings(cwd, KNOWN_LEGS);
  const state = resolveLeg(cwd, bookings);
  const inspection = checkIgnored(root, paperPaths(bookings));

  // Standing on the trunk, "where does this docket stand" has no docket to be about, and the
  // honest answer is every docket there is. Chosen by where the operator stands rather than by a
  // flag, so the verb still answers exactly one question.
  if (!state.docketOpen) {
    io.out(renderFleet(trunkName(state), fleet(root, bookings), inspection));
    return 0;
  }

  io.out(renderPosition(state, inspection));
  return 0;
}

/**
 * `waybill fleet` — every open docket in every repository at or below here.
 *
 * The first verb that works outside a repository, and the only one besides `help` that calls no
 * {@link repoRoot}: standing in `~/Projects` is a legitimate place to ask this, and it is the place
 * the question is most worth asking. Inside a checkout the scan resolves that one repository and
 * reports it alone, because an operator standing in a project is asking about that project.
 *
 * Complete data rather than a fast first frame, on the one-shot path. The scan is run *without*
 * `deferProgress`, so the execute leg's task count is resolved on the synchronous path along with
 * everything else. That is the accuracy-over-speed trade the contract asks of a single frame, and it
 * is stronger than awaiting the deferred lane would be: deferring makes the leg walk treat execute
 * as unfinished (`src/inference.js:180-186`), so a docket whose tasks are all ticked would render at
 * execute (leg 4) with a count beside it rather than at archive (leg 5), and filling the count in
 * afterwards cannot move the leg. Live mode takes the opposite trade, and can: there a later frame
 * corrects the first one.
 *
 * The `io.isTTY` fork is the only thing live mode adds to this file. A pipe, a redirect and
 * `node --test` all take the path below unchanged — one frame, exit 0, not one escape byte — which
 * is what keeps `fleet | grep` working and every golden file valid.
 *
 * @param {string} cwd
 * @param {string[]} args
 * @param {Io} io
 * @returns {number|Promise<number>} exit code, awaited only on the live path
 */
function fleetDashboard(cwd, args, io) {
  /** @type {number|undefined} */
  let depth;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--depth') {
      // A whole number, and at least one: `--depth 0` would scan nothing at all and report an empty
      // fleet, which reads exactly like a machine with nothing in flight.
      const value = args[index + 1];
      if (value === undefined || !/^[0-9]+$/.test(value) || Number(value) < 1) {
        io.err(`waybill: \`--depth\` takes a whole number of directory levels, 1 or more\n${USAGE}\n`);
        return 2;
      }
      depth = Number(value);
      index += 1;
      continue;
    }
    // `--help` is answered by `run` before dispatch, so no other option here is one we know.
    if (arg.startsWith('-')) {
      io.err(`waybill: unknown option \`${arg}\` for \`fleet\`\n${USAGE}\n`);
      return 2;
    }
    io.err(`waybill: \`fleet\` takes no arguments\n${USAGE}\n`);
    return 2;
  }

  if (io.isTTY) return runLive(cwd, depth === undefined ? {} : { depth }, io);

  const model = scanFleet(cwd, depth === undefined ? {} : { depth });
  io.out(renderFleetDashboard(model, io.now()));
  return 0;
}

/**
 * `waybill help` — the one-screen reference page.
 *
 * Calls no {@link repoRoot}: the page reports configuration, never position, so it has an answer
 * outside any repository too. A would-be topic is rejected rather than ignored, because printing
 * the whole page in reply to `help bay` would read as though the topic had been understood.
 *
 * @param {string} cwd
 * @param {string[]} args
 * @param {{out:(text:string)=>void, err:(text:string)=>void}} io
 * @returns {number} exit code
 */
function help(cwd, args, io) {
  // `--help` is answered by `run` before dispatch, so no argument reaching here is one we know.
  if (args.length > 0) {
    io.err(`waybill: \`help\` takes no arguments\n${USAGE}\n`);
    return 2;
  }
  io.out(renderHelp(cwd));
  return 0;
}

/**
 * `waybill doctor` — can this machine run the route at all.
 *
 * Calls no {@link repoRoot}, for {@link help}'s reason: it reports the machine, never a position,
 * so it has an answer outside any repository — which is the machine most likely to need one.
 *
 * Takes no options at all, `--json` included, for the reason `status` gives: `next --json` is the
 * one machine-readable surface, and a second would be another shape to keep in step.
 *
 * **Exit 1, not 2, when a check failed.** Exit 2 is this CLI's "you asked wrongly" code throughout;
 * a failed check is a correct answer to a correct question, so it needs a code of its own.
 *
 * @param {string} cwd used only to resolve the bookings overlay in force
 * @param {string[]} args
 * @param {{out:(text:string)=>void, err:(text:string)=>void}} io
 * @returns {number} 0, or 1 when some check failed
 */
function doctor(cwd, args, io) {
  // `--help` is answered by `run` before dispatch, so no argument reaching here is one we know.
  if (args.length > 0) {
    io.err(`waybill: unknown option \`${args[0]}\` for \`doctor\`\n${USAGE}\n`);
    return 2;
  }

  // Everything on stdout, failures included, for the reason `noWaybill` records: an answer about
  // the machine belongs in the stream a terminal caller reads, and the `!` invocation in the
  // command file is the only surface a session sees.
  const { version, checks } = runChecks(cwd);
  io.out(renderDoctor(checks, version));
  return checks.some((check) => check.verdict === 'fail') ? 1 : 0;
}

/**
 * The on-ramp's state: the brainstorm, whichever tree the question was asked from.
 *
 * Built rather than resolved, and unconditionally so. The brainstorm is not on the route, so there
 * is nothing on disk for `resolveLeg` to infer it from — on a clean trunk the walk honestly answers
 * `bay`, which is the leg that comes *after* this conversation, and handing that off would skip the
 * conversation entirely. `resolveLeg` is still called, for the two facts only it knows: whether the
 * tree already carries a docket, and the warnings it collected on the way.
 *
 * Built here rather than exported from `src/inference.js`, which would be one more caller of a
 * module whose whole contract is "infer from the repository". Nothing about the brainstorm is
 * inferred — it is what happens before there is a repository state to infer from.
 *
 * No `index`: an off-route booking has no position, and {@link renderWaybill} never asks for one
 * because `docketOpen` is false. Claiming `leg 1 of 7` here would name `bay`.
 *
 * The branch is the *trunk's*, not the bay's. `feat/x · no docket open` would be a false claim about
 * a branch that plainly carries one, and `feat/x · leg 2 of 7 (ideate)` a false claim about where
 * that docket stands; this waybill belongs to the trunk, and the warning says why it was printed
 * here anyway. The warning rides in `state.warnings` rather than going to stderr so it lands in the
 * block's own `WARNINGS:` section, where the Task reads it, rather than wherever stderr falls.
 *
 * @param {string} cwd
 * @param {string} root the working tree root {@link repoRoot} resolved
 * @param {Map<string, import('./bookings.js').Booking>} bookings
 * @returns {import('./inference.js').Inference}
 */
function onRamp(cwd, root, bookings) {
  const state = resolveLeg(cwd, bookings);

  return {
    leg: BRAINSTORM,
    completed: [],
    skipped: [],
    booking: bookings.get(BRAINSTORM),
    branch: defaultBranch(root),
    docketOpen: false,
    changeId: null,
    warnings: state.docketOpen
      ? [
          ...state.warnings,
          `new efforts begin on the trunk, and ${state.branch} already carries a docket — the ` +
            'brainstorm writes nothing to disk wherever it is run, but it begins a fresh effort ' +
            'rather than moving this bay\'s docket on',
        ]
      : state.warnings,
  };
}

/**
 * How to open a docket once the brainstorm has decided there should be one.
 *
 * Its own section rather than another line in `NEXT:`, and that placement is load-bearing:
 * `commands/new.md` tells the session to run only the last line of the `NEXT:` block, so a
 * `/waybill:bay` folded in there would cut the branch immediately and skip the conversation the
 * branch is supposed to be named after.
 *
 * Always the `<branch>` placeholder. Deriving a name from what was just discussed is the Full-tier
 * behaviour, and it belongs to `commands/new.md`: this process is pure and stateless, with no
 * access to the session's conversation, so anything it invented here would be a guess dressed as a
 * suggestion. The placeholder is also the honest fallback when nothing was discussed at all.
 *
 * @returns {string} the section, without a trailing newline
 */
function bayHandoff() {
  // Two-space indent on the prose and none on the command, matching every other section: a line
  // the operator copies must carry no indent, or the indent rides along into the paste.
  return [
    'AFTER THE BRAINSTORM:',
    '  if the answer is to build, open the docket by naming its branch — replace <branch> with',
    '  a name drawn from what was just decided, or paste the line as it stands',
    '/waybill:bay <branch>',
  ].join('\n');
}

/**
 * `waybill new` — begin an effort: the brainstorm that decides whether to, and how to start if so.
 *
 * The one Waybill verb whose waybill is for *this* session. In a terminal that distinction is
 * invisible — printing a block is all a CLI can do, because it has no session to invoke anything
 * in — but `/waybill:new` shows the same block and then runs the brainstorm it names.
 *
 * No exit contract of its own, and no branch to take: the fleet cannot change the answer, because
 * `new` is asked before there is a docket to be ambiguous about. Every argument is rejected for the
 * reason `status` rejects them — `next --json` is the one machine-readable surface, and a second one
 * would be another shape to keep in step.
 *
 * @param {string} cwd
 * @param {string[]} args
 * @param {{out:(text:string)=>void, err:(text:string)=>void}} io
 * @returns {number} exit code
 */
function begin(cwd, args, io) {
  // `--help` is answered by `run` before dispatch, so no argument reaching here is one we know.
  if (args.length > 0) {
    io.err(`waybill: unknown option \`${args[0]}\` for \`new\`\n${USAGE}\n`);
    return 2;
  }

  const root = repoRoot(cwd, io);
  if (root === null) return 2;

  const bookings = resolveBookings(cwd, KNOWN_LEGS);
  const state = onRamp(cwd, root, bookings);

  // Concatenated rather than passed to the renderer: `renderWaybill` answers for a docket, and the
  // handoff is about the docket that does not exist yet. It lands after `WARNINGS:`, which is where
  // the last thing to do belongs. The rendered block ends in exactly one newline, so the blank line
  // between the two sections is the one added here, and the result still ends in exactly one.
  io.out(`${renderWaybill(state, checkIgnored(root, paperPaths(bookings)))}\n${bayHandoff()}\n`);
  return 0;
}

/**
 * `waybill bay --list` — the branches a bay could be cut or reopened for, ordered by what the
 * terminal says is being worked on, and nothing changed.
 *
 * It exists for `/waybill:bay` typed with no argument: a session can offer these as a menu, where
 * a bare `bay` could only fail. That failure is still what the CLI gives a bare `bay` — the verb's
 * contract is one branch or a usage error, and a terminal user who forgot the name is better served
 * by being told than by a listing they did not ask for.
 *
 * Exit 0 even when there is nothing to list, since "no branches besides the trunk" is a complete
 * answer rather than a failure, and the `` ! `` invocation that asks drops its Task on a non-zero
 * exit. Everything goes to stdout, which is the only stream that invocation shows.
 *
 * @param {string} cwd
 * @param {Io} io
 * @returns {number} exit code
 */
function listBranches(cwd, io) {
  const root = repoRoot(cwd, io);
  if (root === null) return 2;

  const base = defaultBranch(root);
  const rows = rankBranches(bayCandidates(root), io.signals(), {
    base,
    repoName: path.basename(mainCheckout(root)),
    isValidBranch: (name) => isValidBranch(root, name),
  });
  io.out(renderBaySelect(base, rows));
  return 0;
}

/**
 * `waybill bay <branch>` — cut the branch and its bay, then hand off the leg that follows.
 *
 * Leaving the operator at a bare success message would recreate the exact gap Waybill exists to
 * close, so the waybill is printed here too. It is resolved from the *new* bay rather than from
 * `cwd`: the bay leg takes its stamp from the branch that is checked out, so asked from the
 * operator's tree the answer would still be "create a bay" — the leg just done.
 *
 * `--list` is the one other thing `bay` answers, and it answers it instead of a branch rather than
 * alongside one — see {@link listBranches}.
 *
 * @param {string} cwd
 * @param {string[]} args
 * @param {Io} io
 * @returns {number} exit code
 */
function bay(cwd, args, io) {
  /** @type {string[]} */
  const positional = [];
  /** @type {string|undefined} */
  let bayDir;
  let markdown = false;
  let list = false;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--markdown') {
      markdown = true;
      continue;
    }
    if (arg === '--list') {
      list = true;
      continue;
    }
    if (arg === '--bay-dir') {
      // A missing value would otherwise swallow the branch name, or the flag itself.
      bayDir = args[index + 1];
      if (bayDir === undefined || bayDir.startsWith('-')) {
        io.err(`waybill: \`--bay-dir\` takes a path\n${USAGE}\n`);
        return 2;
      }
      index += 1;
      continue;
    }
    // `--help` is answered by `run` before dispatch, so no other option here is one we know.
    if (arg.startsWith('-')) {
      io.err(`waybill: unknown option \`${arg}\` for \`bay\`\n${USAGE}\n`);
      return 2;
    }
    positional.push(arg);
  }

  if (list) {
    // Rejected rather than ignored. A branch beside `--list` is two requests, and answering either
    // one silently drops the other. `--bay-dir` would do nothing at all: the list finds bays wherever
    // git has them registered, not where the setting says new ones go — so accepting it would let
    // an operator believe the listing had been narrowed to that directory when it had not.
    if (positional.length > 0 || bayDir !== undefined) {
      io.err(`waybill: \`--list\` takes no branch name and no \`--bay-dir\`\n${USAGE}\n`);
      return 2;
    }
    return listBranches(cwd, io);
  }

  const [branch, ...extra] = positional;
  if (!branch || extra.length > 0) {
    io.err(`waybill: \`bay\` takes exactly one branch name\n${USAGE}\n`);
    return 2;
  }

  const root = repoRoot(cwd, io);
  if (root === null) return 2;

  /** @type {import('./bay.js').BayResult} */
  let result;
  try {
    result = openBay(branch, { cwd: root, bayDir });
  } catch (error) {
    // Only this module's own failures are operator-facing; anything else is a bug and must not be
    // dressed up as advice.
    if (!(error instanceof BayError)) throw error;
    io.err(`waybill: ${error.message}\n`);
    return 2;
  }

  const bookings = resolveBookings(result.path, KNOWN_LEGS);
  const state = resolveLeg(result.path, bookings);
  const inspection = checkIgnored(result.path, paperPaths(bookings));

  // The `cd` line itself comes from the renderer, so this block and the one a trunk-resolved
  // `next` prints cannot drift into two shapes of the same instruction. Only the heading above it
  // is `bay`'s own: this surface reports what it just created, and that block is frozen.
  const alreadyThere = isInside(result.path, cwd);
  const heading = alreadyThere
    ? `already inside the ${branch} bay at ${result.path} — nothing to do`
    : result.created
      ? `bay created at ${result.path}`
      : `bay already exists at ${result.path}`;

  // No `cd` in markdown: a session cannot act on one. It is asked to enter this bay instead, with
  // the same `ENTER BAY:` line a named `next` prints, and the handover still ends in
  // `/waybill:next <branch>/<leg>` for the session that comes after it. Never into a bay the
  // cleanup leg is about to remove, for the reason `issueWaybill` gives — `bay` takes no leg token,
  // so the guard is the leg the docket resolved to.
  if (markdown) {
    const enter = !alreadyThere && state.leg !== 'cleanup';
    io.out(`${heading}\n\n`);
    const context = briefContext(result.path, state);
    io.out(renderWaybillMarkdown(state, inspection, { bay: result.path, enter, context }));
    return 0;
  }

  io.out(`${[heading, ...cdLines(result.path, alreadyThere)].join('\n')}\n\n`);
  io.out(renderWaybill(state, inspection));
  return 0;
}

/**
 * Subcommands, as a Map so a bare `constructor` on the command line resolves to nothing.
 *
 * `new` is a reserved word, so the verb and its handler are the one pair here that cannot share a
 * name — the key is what the operator types, and `begin` is what JavaScript will accept.
 */
const COMMANDS = new Map([
  ['new', begin],
  ['bay', bay],
  ['next', next],
  ['status', status],
  ['brief', brief],
  ['fleet', fleetDashboard],
  ['doctor', doctor],
  ['help', help],
]);

/**
 * Argument parsing lives here and only here: `bin/waybill` is a wrapper around this function, and a
 * second parser in the wrapper would drift from it.
 *
 * `signals` is injected alongside the streams because it is the same kind of thing: something
 * outside the repository that a test must be able to replace. Left to itself, `bay --list` reads
 * the real tmux window and shell history, and a suite run inside tmux would order its menus by
 * whatever the developer happened to be doing.
 *
 * @param {string[]} [argv] arguments after the program name
 * @param {{cwd?:string, out?:(text:string)=>void, err?:(text:string)=>void,
 *          signals?:()=>import('./signals.js').Signals, isTTY?:boolean, now?:()=>number,
 *          stdin?:NodeJS.ReadStream}} [options]
 * @returns {number|Promise<number>} exit code — a promise only from `fleet` on a TTY, whose live
 *   loop runs until the operator leaves it. Every other verb answers synchronously, as before.
 */
export function run(argv = [], options = {}) {
  const out = options.out ?? ((text) => process.stdout.write(text));
  const err = options.err ?? ((text) => process.stderr.write(text));
  const signals = options.signals ?? (() => gatherSignals());
  // Unix seconds, the unit every date in the fleet model is already in, so nothing has to divide.
  const now = options.now ?? (() => Math.floor(Date.now() / 1000));
  const isTTY = options.isTTY ?? Boolean(process.stdout.isTTY);
  const stdin = options.stdin ?? process.stdin;
  const cwd = options.cwd ?? process.cwd();
  const [name, ...args] = argv;

  // Help is answered wherever it appears, not only as the first word: `waybill next --help` is what
  // an operator types, and rendering a waybill in reply would be an answer to a different question.
  if (argv.includes('--help') || argv.includes('-h')) {
    out(`${USAGE}\n`);
    return 0;
  }
  if (name === undefined) {
    err(`${USAGE}\n`);
    return 2;
  }

  const command = COMMANDS.get(name);
  if (!command) {
    err(`waybill: unknown command \`${name}\`\n${USAGE}\n`);
    return 2;
  }
  return command(cwd, args, { out, err, signals, isTTY, now, stdin });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // `Promise.resolve` rather than `await`: `fleet` on a TTY is the one command whose exit code is
  // not known until the operator leaves it, and every other verb still settles in the same tick.
  Promise.resolve(run(process.argv.slice(2))).then((code) => {
    process.exitCode = code;
  });
}
