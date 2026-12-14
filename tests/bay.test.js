import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { BayError, isInside, openBay } from '../src/bay.js';
import {
  cleanupAll,
  createRepo,
  defaultBayPath,
  git,
  stubBin,
  tempRoot,
  withEnv,
  withPath,
  writeFile,
} from './helpers/repo-fixture.js';

after(cleanupAll);

/** Absolute path to the real git, resolved before any test shadows it on `PATH`. */
const REAL_GIT = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();

/**
 * A `git` shim that records every invocation and then delegates to the real binary.
 *
 * "No fetch was attempted" is otherwise unobservable: a fetch in a remote-less repository fails
 * silently as far as the return value is concerned, so the only honest way to assert the absence of
 * a network side effect is to watch the calls themselves.
 *
 * @returns {{dir:string, calls:() => string[]}}
 */
function recordingGit() {
  const log = path.join(tempRoot(), 'git-calls.log');
  const dir = stubBin('git', `printf '%s\\n' "$*" >> ${JSON.stringify(log)}\nexec ${REAL_GIT} "$@"`);
  return {
    dir,
    calls: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : []),
  };
}

/**
 * How many worktrees the repository has registered — the count that must not move on a no-op.
 *
 * @param {string} cwd
 * @returns {number}
 */
function worktreeCount(cwd) {
  return git(cwd, ['worktree', 'list', '--porcelain'])
    .split('\n')
    .filter((line) => line.startsWith('worktree ')).length;
}

describe('openBay creates the branch and its bay', () => {
  it('cuts a new branch off origin/<default> and checks it out at the configured path', () => {
    const repo = createRepo({ remote: true, originHead: true });

    const result = openBay('feat/demo', { cwd: repo });

    assert.equal(result.path, defaultBayPath(repo, 'feat/demo'));
    assert.equal(result.created, true);
    assert.equal(result.branchCreated, true);
    assert.equal(result.base, 'origin/main');
    assert.equal(fs.existsSync(result.path), true);
    assert.equal(git(result.path, ['symbolic-ref', '--short', 'HEAD']), 'feat/demo');
  });

  it('leaves the new branch untracked, so `git pull` there cannot merge the default branch in', () => {
    const repo = createRepo({ remote: true, originHead: true });
    const result = openBay('feat/demo', { cwd: repo });

    // `--default` so an unset key is an empty answer rather than the exit 1 the helper throws on.
    assert.equal(git(result.path, ['config', '--default', '', '--get', 'branch.feat/demo.remote']), '');
  });

  it('keeps the slashes in the branch and flattens them only in the path', () => {
    const repo = createRepo({ remote: true, originHead: true });

    const result = openBay('feat/a/b', { cwd: repo });

    assert.equal(path.basename(result.path), `${path.basename(repo)}-feat-a-b`);
    assert.equal(git(result.path, ['symbolic-ref', '--short', 'HEAD']), 'feat/a/b');
  });

  it('checks out a branch that already exists rather than trying to create it again', () => {
    const repo = createRepo({ remote: true, originHead: true });
    git(repo, ['branch', 'feat/existing']);
    const tip = git(repo, ['rev-parse', 'feat/existing']);

    const result = openBay('feat/existing', { cwd: repo });

    assert.equal(result.created, true);
    assert.equal(result.branchCreated, false);
    assert.equal(git(result.path, ['rev-parse', 'HEAD']), tip);
  });
});

describe('openBay checks out a branch only origin has', () => {
  /**
   * A repository whose origin has `feat/remote` one commit ahead of the trunk, pushed from a second
   * clone, so this clone has never fetched it — the fetch `openBay` makes is what reveals it.
   *
   * @returns {{repo:string, tip:string}}
   */
  function pushedElsewhere() {
    const repo = createRepo({ remote: true, originHead: true });
    const other = path.join(tempRoot(), 'other');
    git(path.dirname(other), ['clone', path.join(path.dirname(repo), 'repo-origin.git'), other]);
    git(other, ['checkout', '-b', 'feat/remote']);
    writeFile(path.join(other, 'remote.txt'), 'pushed from elsewhere\n');
    git(other, ['add', 'remote.txt']);
    git(other, ['commit', '-m', 'remote work']);
    git(other, ['push', 'origin', 'feat/remote']);
    return { repo, tip: git(other, ['rev-parse', 'HEAD']) };
  }

  it('fetches first, then cuts the local branch from origin/<branch>, keeping its commits', () => {
    const { repo, tip } = pushedElsewhere();

    const result = openBay('feat/remote', { cwd: repo });

    assert.equal(result.created, true);
    assert.equal(result.branchCreated, true);
    assert.equal(result.base, 'origin/feat/remote');
    assert.equal(git(result.path, ['rev-parse', 'HEAD']), tip);
  });

  it('tracks origin/<branch>, so `git pull` and `git push` there go where the branch came from', () => {
    const { repo } = pushedElsewhere();

    const result = openBay('feat/remote', { cwd: repo });

    assert.equal(git(result.path, ['config', '--get', 'branch.feat/remote.remote']), 'origin');
    assert.equal(git(result.path, ['config', '--get', 'branch.feat/remote.merge']), 'refs/heads/feat/remote');
  });

  it('picks up a branch that was pushed and then deleted locally', () => {
    const repo = createRepo({ remote: true, originHead: true });
    git(repo, ['checkout', '-b', 'feat/pushed']);
    writeFile(path.join(repo, 'pushed.txt'), 'pushed\n');
    git(repo, ['add', 'pushed.txt']);
    git(repo, ['commit', '-m', 'pushed work']);
    git(repo, ['push', 'origin', 'feat/pushed']);
    const tip = git(repo, ['rev-parse', 'HEAD']);
    git(repo, ['checkout', 'main']);
    git(repo, ['branch', '-D', 'feat/pushed']);

    const result = openBay('feat/pushed', { cwd: repo });

    assert.equal(git(result.path, ['rev-parse', 'HEAD']), tip);
    assert.equal(git(result.path, ['config', '--get', 'branch.feat/pushed.remote']), 'origin');
  });

  it('cuts a new, untracked branch instead when an explicit base is given', () => {
    const { repo } = pushedElsewhere();

    const result = openBay('feat/remote', { cwd: repo, base: 'HEAD' });

    assert.equal(result.base, 'HEAD');
    assert.equal(git(result.path, ['rev-parse', 'HEAD']), git(repo, ['rev-parse', 'HEAD']));
    assert.equal(git(result.path, ['config', '--default', '', '--get', 'branch.feat/remote.remote']), '');
  });
});

describe('openBay base selection', () => {
  it('falls back to HEAD and attempts no fetch when the repository has no origin', () => {
    const repo = createRepo({ remote: false });
    const recorder = recordingGit();

    const result = withPath(`${recorder.dir}${path.delimiter}${process.env.PATH}`, () =>
      openBay('feat/demo', { cwd: repo }),
    );

    assert.equal(result.base, 'HEAD');
    assert.equal(result.created, true);
    assert.deepEqual(
      recorder.calls().filter((call) => call.startsWith('fetch')),
      [],
      'a remote-less repository must never be fetched',
    );
  });

  it('still lands on origin/<default> when the repository has no origin/HEAD of its own', () => {
    // With no `origin/HEAD` published, `defaultBranch` falls through to its local-trunk probe. The
    // fetch still has to precede the resolve: it is what repairs `origin/HEAD` and what makes an
    // as-yet-unfetched `origin/<default>` resolvable at all.
    const repo = createRepo({ remote: true, originHead: false });

    assert.equal(openBay('feat/demo', { cwd: repo }).base, 'origin/main');
  });

  it('refuses to guess when the composed base does not resolve', () => {
    // The silent-wrong-base failure mode: with no `origin/HEAD`, `defaultBranch` answers with a
    // probed local trunk, and `origin/<that>` need not exist. A reachable origin hides this — git
    // repairs `origin/HEAD` during the fetch — so the case only shows up when the fetch cannot help,
    // which is exactly when guessing would do the most damage.
    const repo = createRepo({ remote: false });
    git(repo, ['remote', 'add', 'origin', path.join(tempRoot(), 'gone.git')]);

    assert.throws(
      () => openBay('feat/demo', { cwd: repo }),
      (error) =>
        error instanceof BayError &&
        /default branch/.test(error.message) &&
        /set-head/.test(error.message),
    );
    assert.equal(fs.existsSync(defaultBayPath(repo, 'feat/demo')), false);
  });

  it('honours an explicit base and rejects one that does not resolve', () => {
    const repo = createRepo({ remote: true, originHead: true });
    git(repo, ['branch', 'release/1']);

    const result = openBay('feat/demo', { cwd: repo, base: 'release/1' });
    assert.equal(result.base, 'release/1');

    assert.throws(
      () => openBay('feat/other', { cwd: repo, base: 'no/such/ref' }),
      (error) => error instanceof BayError && /no\/such\/ref/.test(error.message),
    );
  });
});

describe('openBay is idempotent', () => {
  it('creates nothing on a second invocation and still reports the path', () => {
    const repo = createRepo({ remote: true, originHead: true });
    const first = openBay('feat/demo', { cwd: repo });
    const before = worktreeCount(repo);

    const second = openBay('feat/demo', { cwd: repo });

    assert.equal(second.path, first.path);
    assert.equal(second.created, false);
    assert.equal(second.branchCreated, false);
    assert.equal(worktreeCount(repo), before);
  });

  it('does nothing at all when called from inside the target bay', () => {
    const repo = createRepo({ remote: true, originHead: true });
    const created = openBay('feat/demo', { cwd: repo });
    const before = worktreeCount(repo);

    const result = openBay('feat/demo', { cwd: created.path });

    assert.equal(result.path, created.path);
    assert.equal(result.created, false);
    assert.equal(worktreeCount(repo), before);
    // The nested-bay failure mode: a bay hung off the bay rather than off the main checkout.
    assert.equal(fs.existsSync(defaultBayPath(created.path, 'feat/demo')), false);
  });

  it('treats a subdirectory of the target as being inside it', () => {
    const repo = createRepo({ remote: true, originHead: true });
    const created = openBay('feat/demo', { cwd: repo });
    const nested = path.join(created.path, 'src', 'deep');
    fs.mkdirSync(nested, { recursive: true });

    assert.equal(openBay('feat/demo', { cwd: nested }).created, false);
  });

  it('refuses the no-op when the registered bay is gone from disk', () => {
    // `git worktree list` still lists a deleted worktree, marked `prunable`. Reporting a clean
    // no-op here would send the operator to `cd` into a directory that is not there.
    const repo = createRepo({ remote: true, originHead: true });
    const created = openBay('feat/demo', { cwd: repo });
    fs.rmSync(created.path, { recursive: true, force: true });

    assert.throws(
      () => openBay('feat/demo', { cwd: repo }),
      (error) => error instanceof BayError && /prune/.test(error.message),
    );
  });
});

describe('openBay adopts a worktree that already holds the branch, wherever it is', () => {
  // The bottlebook shape: the date stays in the branch but not in the directory, and the worktree
  // was made by hand or by `gwt`, so it is nowhere near the path `resolveBayPath` would derive.
  it('reports a dated, slashed branch at .worktrees/<type>_<slug> as its bay and creates nothing', () => {
    const repo = createRepo({ remote: true, originHead: true });
    const existing = path.join(repo, '.worktrees', 'feat_bar-tab');
    git(repo, ['worktree', 'add', '-b', '2026-11-25/feat/bar-tab', existing]);
    const before = worktreeCount(repo);

    const result = openBay('2026-11-25/feat/bar-tab', { cwd: repo });

    assert.deepEqual(result, { path: existing, created: false, branchCreated: false, base: null });
    assert.equal(worktreeCount(repo), before);
    assert.equal(fs.existsSync(defaultBayPath(repo, '2026-11-25/feat/bar-tab')), false);
  });

  it('adopts one outside the checkout too, the way bay --list and the fleet already count it', () => {
    const repo = createRepo({ remote: true, originHead: true });
    const sibling = path.join(tempRoot(), 'elsewhere-feat-thing');
    git(repo, ['worktree', 'add', '-b', 'feat/thing', sibling]);

    const result = openBay('feat/thing', { cwd: repo });

    assert.equal(result.path, fs.realpathSync(sibling));
    assert.equal(result.created, false);
  });

  it('names the prune remedy when the worktree holding the branch is gone from disk', () => {
    const repo = createRepo({ remote: true, originHead: true });
    const existing = path.join(repo, '.worktrees', 'feat_gone');
    git(repo, ['worktree', 'add', '-b', 'feat/gone', existing]);
    fs.rmSync(existing, { recursive: true, force: true });

    assert.throws(
      () => openBay('feat/gone', { cwd: repo }),
      (error) => error instanceof BayError && /prune/.test(error.message) && error.message.includes(existing),
    );
  });
});

describe('openBay refuses what git would only half-explain', () => {
  it('names the remedy for a repository with no commits instead of creating an orphan', () => {
    const repo = createRepo({ commit: false });

    assert.throws(
      () => openBay('feat/demo', { cwd: repo }),
      (error) => error instanceof BayError && /no commits/.test(error.message),
    );
    const target = defaultBayPath(repo, 'feat/demo');
    assert.equal(fs.existsSync(target), false, 'an orphan bay was created behind the guard');
  });

  it('says where a branch is already checked out, including the main checkout', () => {
    const repo = createRepo({ remote: true, originHead: true });
    git(repo, ['checkout', '-b', 'feat/thing']);

    assert.throws(
      () => openBay('feat/thing', { cwd: repo }),
      (error) =>
        error instanceof BayError &&
        error.message.includes('feat/thing') &&
        error.message.includes(repo),
    );
  });

  it('distinguishes an occupied directory from a registered bay', () => {
    const repo = createRepo({ remote: true, originHead: true });
    const target = defaultBayPath(repo, 'feat/demo');
    writeFile(path.join(target, 'stray.txt'), 'not a worktree\n');

    assert.throws(
      () => openBay('feat/demo', { cwd: repo }),
      (error) => error instanceof BayError && /already exists/.test(error.message),
    );
  });

  it('rejects a branch name git would not accept, before anything is mutated', () => {
    const repo = createRepo({ remote: true, originHead: true });

    for (const name of ['feat/x y', 'feat/..x', '--force']) {
      assert.throws(
        () => openBay(name, { cwd: repo }),
        (error) => error instanceof BayError && /branch name/.test(error.message),
        `accepted \`${name}\``,
      );
    }
    assert.equal(worktreeCount(repo), 1);
  });

  it('rejects an empty branch name', () => {
    const repo = createRepo({ remote: true, originHead: true });

    assert.throws(
      () => openBay('', { cwd: repo }),
      (error) => error instanceof BayError && /branch/.test(error.message),
    );
  });

  it('reports being outside a repository as its own failure, not as a raw throw', () => {
    assert.throws(
      () => openBay('feat/demo', { cwd: tempRoot() }),
      (error) => error instanceof BayError && /not inside a git repository/.test(error.message),
    );
  });
});

describe('openBay honours the configured bay directory', () => {
  it('reproduces the old sibling convention when waybill.baydir is `..`', () => {
    const repo = createRepo({ remote: true, originHead: true });
    git(repo, ['config', 'waybill.baydir', '..']);

    const result = openBay('feat/demo', { cwd: repo });

    assert.equal(result.path, path.join(path.dirname(repo), `${path.basename(repo)}-feat-demo`));
    assert.equal(git(result.path, ['symbolic-ref', '--short', 'HEAD']), 'feat/demo');
  });

  it('lets an explicit bayDir win over the environment, and creates the container on the way', () => {
    const repo = createRepo({ remote: true, originHead: true });

    const result = withEnv({ WAYBILL_BAY_DIR: 'from-env' }, () =>
      openBay('feat/demo', { cwd: repo, bayDir: 'from-caller' }),
    );

    assert.equal(result.path, path.join(repo, 'from-caller', `${path.basename(repo)}-feat-demo`));
    assert.equal(fs.existsSync(result.path), true);
    assert.equal(fs.existsSync(path.join(repo, 'from-env')), false);
  });

  it('reads WAYBILL_BAY_DIR when the caller names nothing', () => {
    const repo = createRepo({ remote: true, originHead: true });
    const elsewhere = tempRoot();

    const result = withEnv({ WAYBILL_BAY_DIR: elsewhere }, () => openBay('feat/demo', { cwd: repo }));

    assert.equal(result.path, path.join(elsewhere, `${path.basename(repo)}-feat-demo`));
  });
});

describe('openBay keeps a bay inside the checkout out of the way', () => {
  /** @param {string} repo */
  const exclude = (repo) => path.join(repo, '.git', 'info', 'exclude');

  it('ignores the container through .git/info/exclude, never the tracked .gitignore', () => {
    const repo = createRepo({ remote: true, originHead: true });

    openBay('feat/demo', { cwd: repo });

    assert.equal(git(repo, ['status', '--short']), '', 'the bay showed up as untracked');
    assert.equal(fs.existsSync(path.join(repo, '.gitignore')), false, 'wrote to the host repo');
    assert.match(fs.readFileSync(exclude(repo), 'utf8'), /^\/\.claude\/worktrees\/$/m);
  });

  it('appends the line once however many times bay is run', () => {
    const repo = createRepo({ remote: true, originHead: true });
    openBay('feat/one', { cwd: repo });
    openBay('feat/two', { cwd: repo });
    openBay('feat/one', { cwd: repo });

    const matches = fs
      .readFileSync(exclude(repo), 'utf8')
      .split('\n')
      .filter((line) => line.trim() === '/.claude/worktrees/');
    assert.equal(matches.length, 1);
  });

  it('writes to the common git dir when bay is run from inside a bay', () => {
    const repo = createRepo({ remote: true, originHead: true });
    const created = openBay('feat/demo', { cwd: repo });
    fs.writeFileSync(exclude(repo), '# nothing here\n');

    openBay('feat/other', { cwd: created.path });

    assert.match(fs.readFileSync(exclude(repo), 'utf8'), /^\/\.claude\/worktrees\/$/m);
  });

  it('leaves the exclude file untouched when the container is outside the checkout', () => {
    const repo = createRepo({ remote: true, originHead: true });
    git(repo, ['config', 'waybill.baydir', '..']);
    const before = fs.readFileSync(exclude(repo), 'utf8');

    openBay('feat/demo', { cwd: repo });

    assert.equal(fs.readFileSync(exclude(repo), 'utf8'), before);
  });
});

describe('isInside', () => {
  it('accepts the path itself and any descendant, and rejects a sibling', () => {
    const root = tempRoot();
    const target = path.join(root, 'repo-feat-demo');
    fs.mkdirSync(path.join(target, 'src'), { recursive: true });

    assert.equal(isInside(target, target), true);
    assert.equal(isInside(target, path.join(target, 'src')), true);
    assert.equal(isInside(target, root), false);
    assert.equal(isInside(target, `${target}-other`), false);
  });
});
