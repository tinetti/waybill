import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

/**
 * Run git and return its trimmed stdout, or `null` when git fails for any reason.
 * Queries never throw: a fresh `git init` with no commits and a directory outside any repository
 * are both expected states for a tool that inspects whatever repo it is pointed at.
 *
 * @param {string} cwd
 * @param {string[]} args
 * @returns {string|null}
 */
function tryGit(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.error || result.status !== 0) return null;
  return result.stdout.trim();
}

/**
 * A git config value read as a path, or `null` when the key is unset or git cannot answer.
 *
 * `--type=path` is what expands a leading `~`, and an operator writing a directory into their
 * global config writes `~/...`. Doing the expansion here rather than by hand keeps Waybill from
 * owning a second, worse opinion about what a home directory is.
 *
 * @param {string} cwd
 * @param {string} key
 * @returns {string|null}
 */
export function configPath(cwd, key) {
  return tryGit(cwd, ['config', '--type=path', '--get', key]);
}

/**
 * `os.homedir()` where it can answer, `null` where it cannot. Like every other query here, it never
 * throws: a home directory the OS will not name is a state to fall back from, not a crash.
 *
 * @returns {string|null}
 */
function homeDirectory() {
  try {
    return os.homedir() || null;
  } catch {
    return null;
  }
}

/**
 * A leading `~` replaced with the home directory. Anything else is returned untouched — a `~` that
 * is not the first segment is a legal directory name, and a home directory nobody can name is not a
 * reason to root a path at `''`.
 *
 * This exists only for the tiers git does not read. {@link configPath} already gets the expansion
 * from `--type=path`, and that tier keeps it: git also resolves `~user`, which needs a passwd
 * lookup this deliberately does not do. The asymmetry is the price of not owning a second, worse
 * opinion about what a home directory is.
 *
 * `process.env.HOME` is read ahead of `os.homedir()`, and at every call rather than once into a
 * constant, because a test that hands in a home of its own is the only way to assert this at all.
 *
 * Whitespace around the value is not meaningful — every tier that consumes this trims its answer —
 * so a padded ` ~/bays` expands rather than becoming a directory named `~`.
 *
 * @template {string|null|undefined} T
 * @param {T} value
 * @returns {T|string}
 */
export function expandTilde(value) {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (trimmed !== '~' && !trimmed.startsWith('~/')) return value;
  const home = process.env.HOME || homeDirectory();
  return home ? path.join(home, trimmed.slice(1)) : value;
}

/**
 * Absolute path to the main checkout — the anchor every derived path hangs off.
 *
 * Ported from `git-main-worktree` (tinetti_dev_tools/files/zsh/git.zsh:115-117), but the literal
 * `worktree ` prefix is sliced rather than split on whitespace so paths containing spaces survive.
 *
 * @param {string} cwd
 * @returns {string} absolute path
 * @throws {Error} when `cwd` is not inside a git repository
 */
export function mainCheckout(cwd) {
  const listing = tryGit(cwd, ['worktree', 'list', '--porcelain']);
  const first = listing?.split('\n').find((line) => line.startsWith('worktree '));
  if (!first) throw new Error(`not a git repository: ${cwd}`);
  return first.slice('worktree '.length);
}

/**
 * @typedef {{path:string, branch:string|null, prunable:boolean}} WorktreeRecord
 */

/**
 * Every worktree git has registered, in git's own order, including ones whose directory has since
 * been deleted — those carry a `prunable` line, and conflating them with live ones is what turns
 * an idempotence guard into a `cd` into nothing, and a fleet listing into a docket that reads as
 * stalled rather than gone.
 *
 * `branch` is null for a detached HEAD, which `--porcelain` reports as `detached` instead: a
 * worktree with no branch has nothing to hang a docket on.
 *
 * This lives beside {@link mainCheckout} rather than in the module that creates bays because both
 * the mutation path and the read-only fleet listing ask git the same question, and two parsers of
 * one output eventually disagree about what a worktree is.
 *
 * @param {string} cwd
 * @returns {WorktreeRecord[]}
 */
export function listWorktrees(cwd) {
  const listing = tryGit(cwd, ['worktree', 'list', '--porcelain']);
  if (listing === null) return [];

  /** @type {WorktreeRecord[]} */
  const records = [];
  for (const line of listing.split('\n')) {
    // The `worktree ` prefix is sliced rather than split on whitespace so paths with spaces survive.
    if (line.startsWith('worktree ')) {
      records.push({ path: line.slice('worktree '.length), branch: null, prunable: false });
      continue;
    }
    const current = records[records.length - 1];
    if (!current) continue;
    if (line.startsWith('branch refs/heads/')) current.branch = line.slice('branch refs/heads/'.length);
    if (line === 'prunable' || line.startsWith('prunable ')) current.prunable = true;
  }
  return records;
}

/**
 * Every local branch, in git's own order — sorted by ref name, so the same set of branches always
 * lists the same way and a menu built from it can be asserted on.
 *
 * `for-each-ref` rather than `git branch`, whose `* ` and `+ ` markers would have to be stripped by
 * hand; it is the same reason {@link isMerged} asks for a `--format`.
 *
 * @param {string} cwd
 * @returns {string[]} empty outside a repository, or in one with no commits yet
 */
export function localBranches(cwd) {
  const listing = tryGit(cwd, ['for-each-ref', '--format=%(refname:short)', 'refs/heads/']);
  return listing ? listing.split('\n').filter(Boolean) : [];
}

/**
 * Whether git would accept `name` as a new branch — the same check `openBay` makes before it
 * mutates anything, asked here as a query so a *suggested* name is never one `bay` then refuses.
 *
 * @param {string} cwd
 * @param {string} name
 * @returns {boolean}
 */
export function isValidBranch(cwd, name) {
  return tryGit(cwd, ['check-ref-format', '--branch', name]) !== null;
}

/**
 * Where bays go when nothing says otherwise: inside the main checkout, under the same container
 * name Herdr's worktree mod uses, and excluded from git through `.git/info/exclude`.
 */
const DEFAULT_BAY_DIR = '.worktrees';

/**
 * The directory bays are created in, as configured — an absolute path, or one relative to the main
 * checkout. Left unresolved here so {@link resolveBayPath} can spend a single `mainCheckout` call.
 *
 * The env var wins over the git config for the usual reason: a shell that exports it is answering
 * for one invocation, and the config is answering for the machine. Blank is not an answer at
 * either tier — `WAYBILL_BAY_DIR=` would otherwise resolve every bay onto the checkout root itself.
 *
 * Both configured tiers expand a leading `~`, by the route each one has: git's own `--type=path`
 * for the config, {@link expandTilde} for the environment. `override` is left literal, because it
 * arrives as an argument a shell has already expanded.
 *
 * @param {string} cwd
 * @param {string} [override] a value from the caller, ahead of both tiers
 * @returns {string}
 */
function configuredBayDir(cwd, override) {
  const tiers = [override, expandTilde(process.env.WAYBILL_BAY_DIR), configPath(cwd, 'waybill.baydir')];
  return tiers.find((value) => value !== undefined && value !== null && value.trim() !== '')?.trim() ?? DEFAULT_BAY_DIR;
}

/**
 * A branch name as a single directory name — a port of Herdr's worktree `slug`, kept exact so a
 * bay and a Herdr worktree for the same branch get the same folder.
 *
 * Every run of anything but letters, marks, digits, `.`, `_` and `-` becomes one `-`, after NFC
 * normalisation; leading and trailing dashes are trimmed. A name with nothing left (`///`) falls
 * back to an FNV-1a hash of the original, so two symbol-only branches do not share a folder.
 *
 * @param {string} branch
 * @returns {string}
 */
export function branchSlug(branch) {
  const normalized = branch.normalize('NFC');
  const name = normalized.replace(/[^\p{L}\p{M}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '');
  if (name) return name;
  let hash = 2166136261;
  for (const char of normalized) hash = Math.imul(hash ^ /** @type {number} */ (char.codePointAt(0)), 16777619);
  return `branch-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * A repository's name, from its common git dir — Herdr's rule: the main checkout's directory, or,
 * for a bare repository kept beside its worktrees as `<project>/.bare`, the project's.
 *
 * @param {string} commonDir absolute `git rev-parse --git-common-dir`
 * @returns {string}
 */
export function repoNameFromCommonDir(commonDir) {
  const main = commonDir.endsWith('/.git') ? commonDir.slice(0, -'/.git'.length) : commonDir;
  const parts = main.split('/');
  return parts.at(-1) === '.bare' ? /** @type {string} */ (parts.at(-2)) : /** @type {string} */ (parts.at(-1));
}

/**
 * The name bays of this repository are grouped under. Asked of the common git dir rather than of
 * {@link mainCheckout}, because a `<project>/.bare` layout's first worktree is the bare directory.
 *
 * @param {string} cwd
 * @returns {string}
 * @throws {Error} when `cwd` is not inside a git repository
 */
export function repoName(cwd) {
  const commonDir = tryGit(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  if (!commonDir) throw new Error(`not a git repository: ${cwd}`);
  return repoNameFromCommonDir(commonDir);
}

/**
 * Where a branch's bay lives: `<container>/<repo>/<slug(branch)>` — Herdr's worktree layout, so a
 * container of `~/.herdr/worktrees` puts a bay exactly where Herdr would put the same worktree.
 *
 * With the default container inside the checkout the `<repo>` level is redundant, and kept anyway:
 * one shape for every container is what makes pointing Waybill at Herdr's a setting, not a fork.
 *
 * This is where a bay *would* be cut. A bay that already exists — one cut under an older default,
 * or by hand — is found by {@link existingBay}, and wins wherever a bay is reported.
 *
 * @param {string} branch
 * @param {string} cwd
 * @param {{bayDir?:string}} [options] `bayDir` overrides `WAYBILL_BAY_DIR` and `waybill.baydir`
 * @returns {string} absolute path
 */
export function resolveBayPath(branch, cwd, options = {}) {
  const main = mainCheckout(cwd);
  // `resolve` rather than `join`: an absolute setting is the container as it stands, and a relative
  // one is anchored to the main checkout rather than to whatever directory the operator is in.
  const container = path.resolve(main, configuredBayDir(cwd, options.bayDir));
  return path.join(container, repoName(cwd), branchSlug(branch));
}

/**
 * The linked worktree that has `branch` checked out, wherever it is, or `null`. The main checkout
 * is not a bay, and a registration whose directory is gone is not one either.
 *
 * @param {string} branch
 * @param {string} cwd
 * @returns {string|null}
 */
export function existingBay(branch, cwd) {
  const [, ...linked] = listWorktrees(cwd);
  return linked.find((record) => record.branch === branch && !record.prunable)?.path ?? null;
}

/**
 * The checked-out branch, or `null` on a detached HEAD or outside a repository.
 *
 * `git symbolic-ref` is used rather than `rev-parse --abbrev-ref HEAD`, which exits 128 in a
 * repository with zero commits.
 *
 * @param {string} cwd
 * @returns {string|null}
 */
export function currentBranch(cwd) {
  return tryGit(cwd, ['symbolic-ref', '--short', 'HEAD']);
}

/**
 * True when the repository has an `origin` remote.
 *
 * @param {string} cwd
 * @returns {boolean}
 */
export function hasRemote(cwd) {
  return tryGit(cwd, ['remote', 'get-url', 'origin']) !== null;
}

/**
 * Trunk names probed when the remote publishes no `origin/HEAD`, in preference order.
 * The list exists so a remoteless `master` repository is not told its base is `main`, which would
 * report a docket open while standing on the trunk.
 */
const BASE_CANDIDATES = ['main', 'master', 'trunk'];

/**
 * The branch new work forks from: `origin/HEAD` when the remote publishes one, otherwise the first
 * conventional trunk that exists locally, otherwise `main`.
 *
 * Never returns the current branch. The previous self-referential fallback made `branch === base`
 * unconditionally true in a remoteless repository, so a docket could never be seen to open there.
 * Never fetches — fetching is a side effect belonging to the bay command, not to a query inference
 * calls repeatedly.
 *
 * @param {string} cwd
 * @returns {string}
 */
export function defaultBranch(cwd) {
  const head = tryGit(cwd, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
  if (head) return head.replace(/^origin\//, '');

  for (const candidate of BASE_CANDIDATES) {
    if (tryGit(cwd, ['rev-parse', '--verify', '--quiet', `refs/heads/${candidate}`]) !== null) {
      return candidate;
    }
  }
  return BASE_CANDIDATES[0];
}

/** How many superproject hops are walked before the chain is treated as pathological. */
const MAX_SUBMODULE_DEPTH = 16;

/**
 * The outermost superproject working tree containing `cwd`, or `null` when `cwd` is not inside a
 * submodule at all.
 *
 * The chain is walked to the top rather than hopped once: a submodule of a submodule would
 * otherwise still answer for the wrong repository, which is the whole point of asking.
 *
 * @param {string} cwd
 * @returns {string|null} absolute path, or `null` when there is no superproject
 */
export function superprojectRoot(cwd) {
  let current = cwd;
  for (let hop = 0; hop < MAX_SUBMODULE_DEPTH; hop += 1) {
    const parent = tryGit(current, ['rev-parse', '--show-superproject-working-tree']);
    if (!parent) return hop === 0 ? null : current;
    current = parent;
  }
  return current;
}

/**
 * True when `cwd` sits in a bay — a linked git worktree — rather than in the main checkout.
 *
 * A submodule also has a git-dir distinct from its superproject's, so the superproject check comes
 * first — otherwise a submodule would anchor bay paths to the wrong repository.
 *
 * @param {string} cwd
 * @returns {boolean}
 */
export function inBay(cwd) {
  const superproject = tryGit(cwd, ['rev-parse', '--show-superproject-working-tree']);
  if (superproject === null || superproject !== '') return false;

  const dirs = tryGit(cwd, ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir']);
  if (dirs === null) return false;
  const [gitDir, commonDir] = dirs.split('\n');
  return Boolean(gitDir) && Boolean(commonDir) && gitDir !== commonDir;
}

/**
 * The working tree root of `cwd` — the bay's own root when inside one.
 *
 * This is not interchangeable with {@link mainCheckout}: stamps resolve their globs against
 * the tree the operator is actually editing, while the main checkout is only the anchor derived
 * paths hang off.
 *
 * @param {string} cwd
 * @returns {string|null} absolute path, or `null` outside a repository
 */
export function checkoutRoot(cwd) {
  return tryGit(cwd, ['rev-parse', '--show-toplevel']);
}

/**
 * Split git's multi-line output into entries.
 *
 * `''.split('\n')` yields `['']`, and an empty diff is the common case here rather than the
 * exception it is for this module's other callers, so the empty entry has to be dropped.
 *
 * @param {string} output
 * @returns {string[]}
 */
function lines(output) {
  return output.split('\n').filter(Boolean);
}

/**
 * Every path the current branch introduces relative to `base` — committed, staged, unstaged and
 * untracked — as repository-relative forward-slash paths.
 *
 * `null` means the question could not be answered: the refs share no history, or `base` does not
 * exist. That is deliberately distinct from `[]` ("nothing changed"), because a caller that scopes
 * stamps by this set must stamp nothing when it cannot tell, rather than fall back to matching
 * whatever is on disk and reinstate the bug this exists to fix.
 *
 * The one directory shape that can appear is a trailing-slash entry: `git diff --name-only` reports
 * files, but `git ls-files --others` collapses an untracked nested repository to `vendor/sub/`.
 * Neither shape can equal a walked file path, so a `stampPath` naming a directory cannot stamp a
 * docket.
 *
 * @param {string} cwd
 * @param {string} base the base branch *name*, not a ref
 * @returns {string[]|null}
 */
export function changedPaths(cwd, base) {
  // `git clone -b feat/x` creates no local `main`, and git does not resolve a bare `main` to
  // `refs/remotes/origin/main`, so the branch name {@link defaultBranch} correctly answers with is
  // not a rev in that clone. The remote-tracking ref names the same commit; without this retry
  // every path-stamped leg would report not-done forever in an entirely ordinary clone.
  const mergeBase =
    tryGit(cwd, ['merge-base', base, 'HEAD']) ?? tryGit(cwd, ['merge-base', `origin/${base}`, 'HEAD']);
  if (mergeBase === null) return null;

  // `git diff <commit>` compares the working tree to the commit, so committed, staged and unstaged
  // changes all arrive in one call; only untracked files need the second.
  const tracked = tryGit(cwd, ['diff', '--name-only', mergeBase]);
  const untracked = tryGit(cwd, ['ls-files', '--others', '--exclude-standard', '--full-name']);
  if (tracked === null || untracked === null) return null;

  return [...lines(tracked), ...lines(untracked)];
}

/**
 * True when every commit on `branch` is already contained in `base`.
 *
 * `--format` is used rather than parsing `git branch`'s decorated output, whose leading `* ` marker
 * and `+ ` worktree marker would otherwise have to be stripped by hand.
 *
 * @param {string} branch
 * @param {string} base
 * @param {string} cwd
 * @returns {boolean}
 */
export function isMerged(branch, base, cwd) {
  const listing = tryGit(cwd, ['branch', '--merged', base, '--format=%(refname:short)']);
  if (listing === null) return false;
  return listing.split('\n').some((line) => line.trim() === branch);
}
