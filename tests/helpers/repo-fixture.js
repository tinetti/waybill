import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { resolveBayPath } from '../../src/repo.js';
import { ensureBayIgnored } from '../../src/bay.js';

// The code under test spawns git with *this* process's environment, so the developer's own
// `waybill.baydir` — or a stray `WAYBILL_BAY_DIR` — would otherwise decide where every fixture's
// bay lands, and the suite would pass or fail on a machine setting. Neutralised once, here, so no
// test has to remember: every suite that touches a repository imports this module.
process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_SYSTEM = '/dev/null';
delete process.env.WAYBILL_BAY_DIR;

/**
 * @typedef {{ dir:string, repo:string, branch:string }} LegFixture
 *   `dir` is where inference should be run; `repo` is always the main checkout.
 *
 *   Declared here rather than in one of the fixtures because every fixture returns it and every
 *   fixture already imports this module — hanging the shared type off whichever fixture happens to
 *   come first in the chain is what left it stranded the last time the route was renamed.
 */

/** Temp roots created by this module, removed by {@link cleanupAll}. @type {string[]} */
const roots = [];

const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_AUTHOR_NAME: 'Waybill Fixture',
  GIT_AUTHOR_EMAIL: 'fixture@waybill.test',
  GIT_COMMITTER_NAME: 'Waybill Fixture',
  GIT_COMMITTER_EMAIL: 'fixture@waybill.test',
};

/**
 * Run git in `cwd`, throwing on a non-zero exit so a broken fixture fails loudly.
 *
 * `env` overlays {@link GIT_ENV} for the one call, which is how a fixture pins a commit's date:
 * `GIT_AUTHOR_DATE`/`GIT_COMMITTER_DATE` have to reach git's own process, and the suite's git
 * environment is a snapshot taken at import so `process.env` cannot be used to smuggle them in.
 *
 * @param {string} cwd
 * @param {string[]} args
 * @param {Record<string,string>} [env] extra environment variables for this invocation
 * @returns {string} trimmed stdout
 */
export function git(cwd, args, env) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...GIT_ENV, ...env } });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed in ${cwd}: ${result.stderr.trim()}`);
  }
  return result.stdout.trim();
}

/**
 * A fresh temp directory whose path is fully resolved (macOS `/var` → `/private/var`), so path
 * assertions are not defeated by the tmpdir symlink.
 *
 * @returns {string}
 */
export function tempRoot() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'waybill-')));
  roots.push(root);
  return root;
}

/**
 * @typedef {{ name?: string, branch?: string, commit?: boolean, remote?: boolean,
 *             originHead?: boolean, root?: string }} RepoOptions
 */

/**
 * Build a throwaway git repository.
 *
 * @param {RepoOptions} [options]
 * @returns {string} absolute path to the repository working tree
 */
export function createRepo(options = {}) {
  const { name = 'repo', branch = 'main', commit = true, remote = false, originHead = false } = options;
  const root = options.root ?? tempRoot();
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  git(dir, ['init', '-b', branch]);

  if (commit) {
    fs.writeFileSync(path.join(dir, 'README.md'), '# fixture\n');
    git(dir, ['add', 'README.md']);
    git(dir, ['commit', '-m', 'initial']);
  }

  if (remote) {
    const bare = path.join(root, `${name}-origin.git`);
    git(root, ['init', '--bare', '-b', branch, bare]);
    git(dir, ['remote', 'add', 'origin', bare]);
    if (commit) {
      git(dir, ['push', '-u', 'origin', branch]);
      if (originHead) git(dir, ['symbolic-ref', 'refs/remotes/origin/HEAD', `refs/remotes/origin/${branch}`]);
    }
  }

  return dir;
}

/**
 * Where a branch's bay lands with nothing configured — written out longhand rather than derived,
 * so an assertion against it cannot agree with a broken {@link resolveBayPath}.
 *
 * @param {string} repoDir main checkout
 * @param {string} branch
 * @returns {string} absolute path
 */
export function defaultBayPath(repoDir, branch) {
  const name = `${path.basename(repoDir)}-${branch.replace(/\//g, '-')}`;
  return path.join(repoDir, '.claude', 'worktrees', name);
}

/**
 * Add a linked worktree where Waybill would put it, so leg inference finds it.
 *
 * The path comes from {@link resolveBayPath} rather than a copy of the derivation: a fixture that
 * honours `waybill.baydir` is the only kind that can be used to test it. The ignore line is the
 * same one `openBay` writes — without it a nested bay is an embedded repository, and any fixture
 * that runs `git add -A` in the main checkout would stage it as a gitlink.
 *
 * @param {string} repoDir main checkout
 * @param {string} branch new branch to check out there
 * @param {string} [from] the rev the branch is cut from, defaulting to the main checkout's HEAD —
 *   the only way to build a bay that is genuinely stacked on another branch rather than on trunk
 * @returns {string} absolute path to the linked worktree
 */
export function addWorktree(repoDir, branch, from) {
  const target = resolveBayPath(branch, repoDir);
  git(repoDir, ['worktree', 'add', '--no-track', '-b', branch, target, ...(from ? [from] : [])]);
  ensureBayIgnored(repoDir, path.dirname(target));
  return target;
}

/**
 * Add `childDir` as a submodule of `parentDir`.
 *
 * @param {string} parentDir
 * @param {string} childDir
 * @param {string} [at] path within the parent
 * @returns {string} absolute path to the submodule working tree
 */
export function addSubmodule(parentDir, childDir, at = 'sub') {
  git(parentDir, ['-c', 'protocol.file.allow=always', 'submodule', 'add', childDir, at]);
  git(parentDir, ['commit', '-m', 'add submodule']);
  return path.join(parentDir, at);
}

/**
 * Write an executable stub into a fresh directory suitable for prepending to `PATH`.
 *
 * @param {string} name binary name
 * @param {string} script shell script body (a `#!/bin/sh` shebang is added)
 * @returns {string} the directory containing the stub
 */
export function stubBin(name, script) {
  const dir = path.join(tempRoot(), 'bin');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, `#!/bin/sh\n${script}\n`);
  fs.chmodSync(file, 0o755);
  return dir;
}

/**
 * Run `fn` with `process.env.PATH` replaced, restoring it afterwards.
 *
 * @template T
 * @param {string} value
 * @param {() => T} fn
 * @returns {T}
 */
export function withPath(value, fn) {
  const previous = process.env.PATH;
  process.env.PATH = value;
  try {
    return fn();
  } finally {
    process.env.PATH = previous;
  }
}

/**
 * Run `fn` with environment variables set, restoring every one of them afterwards. A value of
 * `undefined` unsets the variable for the duration.
 *
 * @template T
 * @param {Record<string, string|undefined>} vars
 * @param {() => T} fn
 * @returns {T}
 */
export function withEnv(vars, fn) {
  /** @type {Record<string, string|undefined>} */
  const previous = {};
  for (const [key, value] of Object.entries(vars)) {
    previous[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return fn();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

/**
 * A copy of the current `PATH` with every directory containing any of `names` removed, so a real
 * binary installed on the developer's machine cannot turn an absent-CLI test into a false
 * positive.
 *
 * Variadic by rest parameter rather than by an array argument, so every single-name call site
 * written before the review leg needed `pathWithout('gh', 'glab')` reads and behaves identically.
 *
 * @param {...string} names
 * @returns {string}
 */
export function pathWithout(...names) {
  return (process.env.PATH ?? '')
    .split(path.delimiter)
    .filter((entry) => entry !== '' && !names.some((name) => fs.existsSync(path.join(entry, name))))
    .join(path.delimiter);
}

/**
 * A `PATH` the goldens can be rendered against: the real `openspec`, `gh` and `glab` removed, and
 * a stub `gh` answering `answer` put in their place.
 *
 * Hermetic on purpose. The review leg's stamp asks a forge CLI whether this branch has a request
 * open, and `legIsDone` runs it on every `resolveLeg` — so without this a golden would be a
 * function of whether the developer happens to have `gh` installed and authenticated, and the
 * suite would pass on one machine and fail on the next.
 *
 * `gh` rather than `glab` is arbitrary, and stated rather than left to be inferred: the four-way
 * forge matrix is `tests/review.test.js`'s job, and the goldens only need one stable answer.
 *
 * @param {'none'|'open'} [answer] whether the stub reports a request already open
 * @returns {string}
 */
export function forgePath(answer = 'none') {
  const stub = stubBin('gh', answer === 'open' ? 'echo \'[{"number":7}]\'' : "echo '[]'");
  return [stub, pathWithout('openspec', 'gh', 'glab')].join(path.delimiter);
}

/**
 * Write a file, creating parent directories as needed.
 *
 * @param {string} file
 * @param {string} contents
 * @returns {string} the file path
 */
export function writeFile(file, contents) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
  return file;
}

/**
 * Compare against `<dir>/<name>.<ext>`, or rewrite it when `UPDATE_GOLDEN=1`.
 *
 * Regeneration is deliberately an environment flag rather than a CLI flag: a golden file that
 * rewrites itself during a normal run is a tautology, so the only way to update one is to ask.
 *
 * @param {string} dir
 * @param {string} name
 * @param {string} actual
 * @param {string} [ext]
 */
export function assertGolden(dir, name, actual, ext = 'txt') {
  const file = path.join(dir, `${name}.${ext}`);
  if (process.env.UPDATE_GOLDEN === '1') {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, actual);
  }
  assert.equal(actual, fs.readFileSync(file, 'utf8'), `golden mismatch: ${file}`);
}

/**
 * Commit files to the repository's current branch — papers that have already shipped.
 *
 * Fixtures that only write papers into the working tree cannot reproduce the bug this guards:
 * a stamp must distinguish a paper belonging to the change in flight from one merged long ago,
 * and only committed history makes the two look different.
 *
 * @param {string} repoDir
 * @param {Record<string,string>} files path relative to the repo root -> contents
 * @returns {void}
 */
export function commitPapers(repoDir, files) {
  for (const [relative, contents] of Object.entries(files)) {
    writeFile(path.join(repoDir, relative), contents);
  }
  git(repoDir, ['add', '-A']);
  git(repoDir, ['commit', '-m', 'ship papers']);
}

/** Remove every temp root this module created. */
export function cleanupAll() {
  while (roots.length > 0) {
    const root = roots.pop();
    fs.rmSync(root, { recursive: true, force: true });
  }
}
