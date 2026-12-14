import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

import {
  changedPaths,
  currentBranch,
  defaultBranch,
  hasRemote,
  inBay,
  branchSlug,
  mainCheckout,
  repoName,
  repoNameFromCommonDir,
  resolveBayPath,
} from '../src/repo.js';
import { probeOpenspec } from '../src/openspec.js';
import {
  addSubmodule,
  addWorktree,
  cleanupAll,
  createRepo,
  git,
  pathWithout,
  stubBin,
  tempRoot,
  withEnv,
  withPath,
  writeFile,
} from './helpers/repo-fixture.js';

after(cleanupAll);

describe('mainCheckout', () => {
  it('returns the main checkout from the repository root', () => {
    const repo = createRepo();
    assert.equal(mainCheckout(repo), repo);
  });

  it('returns the main checkout from a subdirectory', () => {
    const repo = createRepo();
    const sub = path.join(repo, 'a', 'b');
    fs.mkdirSync(sub, { recursive: true });
    assert.equal(mainCheckout(sub), repo);
  });

  it('returns the main checkout from inside a bay', () => {
    const repo = createRepo();
    const linked = addWorktree(repo, 'feat/x');
    assert.equal(mainCheckout(linked), repo);
  });

  it('works in a repository with zero commits', () => {
    const repo = createRepo({ commit: false });
    assert.equal(mainCheckout(repo), repo);
  });

  it('works when the repository path contains a space', () => {
    const repo = createRepo({ name: 'my repo' });
    assert.equal(mainCheckout(repo), repo);
  });

  it('throws outside a git repository', () => {
    assert.throws(() => mainCheckout(tempRoot()), /not a git repository/i);
  });
});

describe('branchSlug', () => {
  // Expected values come from Herdr's own `slug` (herdr-app mods/worktree/main.js), run as-is:
  // the point of the port is that both tools name the same branch's folder identically.
  it('flattens each run of path and shell symbols to a single dash', () => {
    assert.equal(branchSlug('feat/x'), 'feat-x');
    assert.equal(branchSlug('feat/a/b'), 'feat-a-b');
    assert.equal(branchSlug('feat/a//b'), 'feat-a-b');
    assert.equal(branchSlug('a b~c^d:e'), 'a-b-c-d-e');
  });

  it('keeps letters, marks, digits, dots, underscores and dashes, in any script', () => {
    assert.equal(branchSlug('fix/ünïcødé-名前'), 'fix-ünïcødé-名前');
    assert.equal(branchSlug('v1.2_rc-3'), 'v1.2_rc-3');
  });

  it('normalises to NFC first, so a decomposed name gets the composed folder', () => {
    assert.equal(branchSlug('e\u0301t\u00e9'), '\u00e9t\u00e9');
  });

  it('trims leading and trailing dashes', () => {
    assert.equal(branchSlug('-lead/trail-'), 'lead-trail');
    assert.equal(branchSlug('@{x}'), 'x');
  });

  it('falls back to a hash of the name when nothing survives, so symbol-only names do not collide', () => {
    assert.equal(branchSlug('///'), 'branch-1d37d324');
    assert.equal(branchSlug('!!!'), 'branch-2d53a722');
  });
});

describe('repoNameFromCommonDir', () => {
  it('names a repository after its main checkout', () => {
    assert.equal(repoNameFromCommonDir('/r/waybill/.git'), 'waybill');
    assert.equal(repoNameFromCommonDir('/r/my repo/.git'), 'my repo');
  });

  it('names a bare repository after its own directory', () => {
    assert.equal(repoNameFromCommonDir('/r/waybill.git'), 'waybill.git');
  });

  it('names a <project>/.bare layout after the project', () => {
    assert.equal(repoNameFromCommonDir('/r/project/.bare'), 'project');
  });
});

describe('repoName', () => {
  it('is the main checkout directory, from the checkout and from inside a bay', () => {
    const repo = createRepo({ name: 'waybill' });
    assert.equal(repoName(repo), 'waybill');
    assert.equal(repoName(addWorktree(repo, 'feat/x')), 'waybill');
  });

  it('is the project for a <project>/.bare layout', () => {
    const root = tempRoot();
    const project = path.join(root, 'project');
    const seed = createRepo({ root, name: 'seed' });
    git(root, ['clone', '--bare', seed, path.join(project, '.bare')]);
    const linked = path.join(project, 'main');
    git(path.join(project, '.bare'), ['worktree', 'add', linked, 'main']);
    assert.equal(repoName(linked), 'project');
  });
});

describe('resolveBayPath', () => {
  it('puts the bay under .worktrees/<repo>/ inside the main checkout by default', () => {
    const repo = createRepo();
    assert.equal(resolveBayPath('plain', repo), path.join(repo, '.worktrees', 'repo', 'plain'));
  });

  it('names the bay with the branch slug', () => {
    const repo = createRepo();
    const dir = path.join(repo, '.worktrees', 'repo');
    assert.equal(resolveBayPath('feat/x', repo), path.join(dir, 'feat-x'));
    assert.equal(resolveBayPath('feat/a/b', repo), path.join(dir, 'feat-a-b'));
    assert.equal(resolveBayPath('!!!', repo), path.join(dir, 'branch-2d53a722'));
  });

  it('derives the same path from inside a bay', () => {
    const repo = createRepo();
    const linked = addWorktree(repo, 'feat/x');
    assert.equal(resolveBayPath('feat/a/b', linked), path.join(repo, '.worktrees', 'repo', 'feat-a-b'));
  });

  it('handles a repository path containing a space', () => {
    const repo = createRepo({ name: 'my repo' });
    assert.equal(resolveBayPath('feat/x', repo), path.join(repo, '.worktrees', 'my repo', 'feat-x'));
  });

  it('works in a repository with zero commits', () => {
    const repo = createRepo({ commit: false, branch: 'ideation/waybill' });
    assert.equal(resolveBayPath('feat/x', repo), path.join(repo, '.worktrees', 'repo', 'feat-x'));
  });

  it('lands exactly where Herdr puts the worktree when the container is ~/.herdr/worktrees', () => {
    const repo = createRepo({ name: 'waybill' });
    const home = tempRoot();
    git(repo, ['config', 'waybill.baydir', '~/.herdr/worktrees']);

    const target = withEnv({ HOME: home }, () => resolveBayPath('feat/x', repo));
    assert.equal(target, `${home}/.herdr/worktrees/waybill/feat-x`);
  });
});

describe('resolveBayPath is configurable', () => {
  it('resolves `..` like any relative container — the repo directory then is the main checkout', () => {
    const repo = createRepo();
    git(repo, ['config', 'waybill.baydir', '..']);
    assert.equal(resolveBayPath('feat/x', repo), path.join(repo, 'feat-x'));

    const linked = addWorktree(repo, 'feat/x');
    assert.equal(linked, path.join(repo, 'feat-x'));
    assert.equal(resolveBayPath('feat/a/b', linked), path.join(repo, 'feat-a-b'));
  });

  it('uses an absolute waybill.baydir as the container directory as it stands', () => {
    const repo = createRepo();
    const elsewhere = tempRoot();
    git(repo, ['config', 'waybill.baydir', elsewhere]);

    assert.equal(resolveBayPath('feat/x', repo), path.join(elsewhere, 'repo', 'feat-x'));
  });

  it('resolves a relative waybill.baydir against the main checkout, not the cwd', () => {
    const repo = createRepo();
    const sub = path.join(repo, 'a', 'b');
    fs.mkdirSync(sub, { recursive: true });
    git(repo, ['config', 'waybill.baydir', 'bays']);

    assert.equal(resolveBayPath('feat/x', sub), path.join(repo, 'bays', 'repo', 'feat-x'));
  });

  it('lets WAYBILL_BAY_DIR win over the git config', () => {
    const repo = createRepo();
    git(repo, ['config', 'waybill.baydir', 'from-config']);

    const target = withEnv({ WAYBILL_BAY_DIR: 'from-env' }, () => resolveBayPath('feat/x', repo));
    assert.equal(target, path.join(repo, 'from-env', 'repo', 'feat-x'));
  });

  it('ignores an empty WAYBILL_BAY_DIR rather than resolving the bay onto the checkout root', () => {
    const repo = createRepo();

    const target = withEnv({ WAYBILL_BAY_DIR: '  ' }, () => resolveBayPath('feat/x', repo));
    assert.equal(target, path.join(repo, '.worktrees', 'repo', 'feat-x'));

    // Blank is not an answer, so the tier below still gets to give one.
    const configured = createRepo();
    git(configured, ['config', 'waybill.baydir', 'from-config']);
    const fellThrough = withEnv({ WAYBILL_BAY_DIR: '  ' }, () => resolveBayPath('feat/x', configured));
    assert.equal(fellThrough, path.join(configured, 'from-config', 'repo', 'feat-x'));
  });

  it('expands a leading tilde in waybill.baydir', () => {
    const repo = createRepo();
    const home = tempRoot();
    git(repo, ['config', 'waybill.baydir', '~/bays']);

    // The fixture pins GIT_CONFIG_GLOBAL to /dev/null, so overriding HOME cannot drag in the
    // developer's own global config — only the expansion is under test.
    const target = withEnv({ HOME: home }, () => resolveBayPath('feat/x', repo));
    assert.equal(target, path.join(home, 'bays', 'repo', 'feat-x'));
  });

  it('expands a leading tilde in WAYBILL_BAY_DIR', () => {
    const repo = createRepo();
    const home = tempRoot();

    const target = withEnv({ HOME: home, WAYBILL_BAY_DIR: '~/bays' }, () => resolveBayPath('feat/x', repo));
    assert.equal(target, path.join(home, 'bays', 'repo', 'feat-x'));

    const bare = withEnv({ HOME: home, WAYBILL_BAY_DIR: '~' }, () => resolveBayPath('feat/x', repo));
    assert.equal(bare, path.join(home, 'repo', 'feat-x'));

    // The tier trims its answer, so padding is not meaningful — and must not be the difference
    // between an expanded home and a directory named `~`.
    const padded = withEnv({ HOME: home, WAYBILL_BAY_DIR: ' ~/bays' }, () => resolveBayPath('feat/x', repo));
    assert.equal(padded, path.join(home, 'bays', 'repo', 'feat-x'));
  });

  it('falls back to the OS home when HOME is unset, rather than leaving a literal tilde', () => {
    const repo = createRepo();

    // A hook or a daemon can run Waybill with no HOME at all. `os.homedir()` asks the OS directly;
    // the remaining case — an OS that will not name a home either — cannot be provoked without
    // injecting the lookup, and is covered by inspection.
    // `os.homedir()` is read inside the block for the same reason the production code reads it
    // there: with HOME unset it answers from the passwd entry, which need not equal $HOME.
    const { target, home } = withEnv({ HOME: undefined, WAYBILL_BAY_DIR: '~/bays' }, () => ({
      target: resolveBayPath('feat/x', repo),
      home: os.homedir(),
    }));
    assert.equal(target, path.join(home, 'bays', 'repo', 'feat-x'));
  });

  it('leaves a tilde that is not the leading segment alone — it is a legal directory name', () => {
    const repo = createRepo();
    const home = tempRoot();

    const target = withEnv({ HOME: home, WAYBILL_BAY_DIR: 'bays/~keep' }, () => resolveBayPath('feat/x', repo));
    assert.equal(target, path.join(repo, 'bays', '~keep', 'repo', 'feat-x'));
  });

  it('lets an explicit bayDir win over both the environment and the config', () => {
    const repo = createRepo();
    git(repo, ['config', 'waybill.baydir', 'from-config']);

    const target = withEnv({ WAYBILL_BAY_DIR: 'from-env' }, () =>
      resolveBayPath('feat/x', repo, { bayDir: 'from-caller' }),
    );
    assert.equal(target, path.join(repo, 'from-caller', 'repo', 'feat-x'));
  });
});

describe('currentBranch', () => {
  it('reports the checked-out branch', () => {
    assert.equal(currentBranch(createRepo({ branch: 'main' })), 'main');
  });

  it('reports the branch of a repository with zero commits', () => {
    assert.equal(currentBranch(createRepo({ commit: false, branch: 'ideation/waybill' })), 'ideation/waybill');
  });

  it('returns null on a detached HEAD', () => {
    const repo = createRepo();
    git(repo, ['checkout', '--detach']);
    assert.equal(currentBranch(repo), null);
  });

  it('returns null outside a git repository', () => {
    assert.equal(currentBranch(tempRoot()), null);
  });
});

describe('hasRemote', () => {
  it('is false for a fresh repository with no origin', () => {
    assert.equal(hasRemote(createRepo()), false);
  });

  it('is true once origin exists', () => {
    assert.equal(hasRemote(createRepo({ remote: true })), true);
  });

  it('is false outside a git repository', () => {
    assert.equal(hasRemote(tempRoot()), false);
  });
});

describe('defaultBranch', () => {
  it('reads origin/HEAD when a remote publishes one', () => {
    const repo = createRepo({ branch: 'trunk', remote: true, originHead: true });
    git(repo, ['checkout', '-b', 'feat/x']);
    assert.equal(defaultBranch(repo), 'trunk');
  });

  it('falls back to a local main when origin publishes no HEAD', () => {
    const repo = createRepo({ branch: 'main', remote: true });
    git(repo, ['checkout', '-b', 'feat/x']);
    assert.equal(defaultBranch(repo), 'main');
  });

  it('falls back to a local master when there is no remote', () => {
    const repo = createRepo({ branch: 'master' });
    git(repo, ['checkout', '-b', 'feat/x']);
    assert.equal(defaultBranch(repo), 'master');
  });

  it('does not throw in a repository with zero commits', () => {
    assert.equal(defaultBranch(createRepo({ commit: false, branch: 'main' })), 'main');
  });
});

describe('defaultBranch without origin/HEAD', () => {
  it('falls back to a local main', () => {
    const repo = createRepo({ branch: 'main' });
    git(repo, ['checkout', '-b', 'feat/thing']);
    assert.equal(defaultBranch(repo), 'main');
  });

  it('falls back to a local master when there is no main', () => {
    const repo = createRepo({ branch: 'master' });
    git(repo, ['checkout', '-b', 'feat/thing']);
    assert.equal(defaultBranch(repo), 'master');
  });

  it('prefers main over master when both exist', () => {
    const repo = createRepo({ branch: 'master' });
    git(repo, ['branch', 'main']);
    git(repo, ['checkout', '-b', 'feat/thing']);
    assert.equal(defaultBranch(repo), 'main');
  });

  it('returns main when no candidate branch exists', () => {
    const repo = createRepo({ branch: 'wip' });
    assert.equal(defaultBranch(repo), 'main');
  });

  it('never returns the current branch as the base', () => {
    const repo = createRepo({ branch: 'main' });
    git(repo, ['checkout', '-b', 'feat/thing']);
    assert.notEqual(defaultBranch(repo), currentBranch(repo));
  });
});

describe('inBay', () => {
  it('is false in the main checkout', () => {
    assert.equal(inBay(createRepo()), false);
  });

  it('is true inside a bay', () => {
    const repo = createRepo();
    assert.equal(inBay(addWorktree(repo, 'feat/x')), true);
  });

  it('is true from a subdirectory of a bay', () => {
    const repo = createRepo();
    const linked = addWorktree(repo, 'feat/x');
    const sub = path.join(linked, 'nested');
    fs.mkdirSync(sub, { recursive: true });
    assert.equal(inBay(sub), true);
  });

  it('is false inside a submodule', () => {
    const root = tempRoot();
    const parent = createRepo({ root, name: 'parent' });
    const child = createRepo({ root, name: 'child' });
    assert.equal(inBay(addSubmodule(parent, child)), false);
  });

  it('is false outside a git repository', () => {
    assert.equal(inBay(tempRoot()), false);
  });

  it('is false in a repository with zero commits', () => {
    assert.equal(inBay(createRepo({ commit: false })), false);
  });
});

describe('probeOpenspec', () => {
  const STUB = [
    'if [ "$1" = "--version" ]; then echo "1.9.0"; exit 0; fi',
    'if [ "$1" = "status" ]; then echo \'{"changeName":"x","isComplete":false}\'; exit 0; fi',
    'exit 1',
  ].join('\n');

  const absent = () => pathWithout('openspec');

  it('reports the CLI as available and records its version and observed fields', () => {
    const cwd = tempRoot();
    const result = withPath(`${stubBin('openspec', STUB)}:${absent()}`, () => probeOpenspec(cwd));
    assert.equal(result.available, true);
    assert.equal(result.version, '1.9.0');
    assert.deepEqual(result.fields, ['changeName', 'isComplete']);
  });

  it('reports unavailable when the CLI is absent', () => {
    const result = withPath(absent(), () => probeOpenspec(tempRoot()));
    assert.equal(result.available, false);
    assert.equal(result.version, undefined);
  });

  it('reports unavailable when the CLI exits non-zero', () => {
    const stub = stubBin('openspec', 'exit 3');
    const result = withPath(`${stub}:${absent()}`, () => probeOpenspec(tempRoot()));
    assert.equal(result.available, false);
  });

  it('records no fields when the status output is not JSON', () => {
    const stub = stubBin(
      'openspec',
      ['if [ "$1" = "--version" ]; then echo "1.9.0"; exit 0; fi', 'echo "not json"', 'exit 0'].join('\n'),
    );
    const result = withPath(`${stub}:${absent()}`, () => probeOpenspec(tempRoot()));
    assert.equal(result.available, true);
    assert.equal(result.fields, undefined);
  });

  it('never throws when the CLI hangs', () => {
    const stub = stubBin(
      'openspec',
      ['if [ "$1" = "--version" ]; then echo "1.9.0"; exit 0; fi', 'sleep 30'].join('\n'),
    );
    const result = withPath(`${stub}:${absent()}`, () => probeOpenspec(tempRoot()));
    assert.equal(result.available, true);
    assert.equal(result.fields, undefined);
  });
});

describe('changedPaths', () => {
  it('is empty on a branch identical to its base', () => {
    const repo = createRepo({ branch: 'main' });
    git(repo, ['checkout', '-b', 'feat/thing']);
    assert.deepEqual(changedPaths(repo, 'main'), []);
  });

  it('reports a file committed on the branch', () => {
    const repo = createRepo({ branch: 'main' });
    git(repo, ['checkout', '-b', 'feat/thing']);
    writeFile(path.join(repo, 'docs', 'new.md'), 'x\n');
    git(repo, ['add', 'docs/new.md']);
    git(repo, ['commit', '-m', 'add']);
    assert.deepEqual(changedPaths(repo, 'main'), ['docs/new.md']);
  });

  it('reports staged, unstaged and untracked files', () => {
    const repo = createRepo({ branch: 'main' });
    git(repo, ['checkout', '-b', 'feat/thing']);

    writeFile(path.join(repo, 'staged.md'), 'a\n');
    git(repo, ['add', 'staged.md']);
    writeFile(path.join(repo, 'README.md'), '# edited\n');
    writeFile(path.join(repo, 'untracked.md'), 'c\n');

    const result = changedPaths(repo, 'main');
    assert.deepEqual([...result].sort(), ['README.md', 'staged.md', 'untracked.md']);
  });

  it('does not report a file that only exists on the base branch', () => {
    const repo = createRepo({ branch: 'main' });
    writeFile(path.join(repo, 'shipped.md'), 'old\n');
    git(repo, ['add', 'shipped.md']);
    git(repo, ['commit', '-m', 'ship']);
    git(repo, ['checkout', '-b', 'feat/thing']);
    assert.deepEqual(changedPaths(repo, 'main'), []);
  });

  it('is null when the base ref does not exist', () => {
    const repo = createRepo({ branch: 'main' });
    assert.equal(changedPaths(repo, 'nonexistent'), null);
  });

  it('falls back to origin/<base> when only the remote-tracking base exists', () => {
    // `git clone -b feat/thing` checks out one branch and creates no local `main`, and git does not
    // resolve a bare `main` to `refs/remotes/origin/main`. Without the retry every path-stamped leg
    // reports not-done forever in a shape of clone that is entirely ordinary.
    const origin = createRepo({ remote: true, originHead: true });
    git(origin, ['checkout', '-b', 'feat/thing']);
    writeFile(path.join(origin, 'docs', 'new.md'), 'a\n');
    git(origin, ['add', '-A']);
    git(origin, ['commit', '-m', 'work']);
    git(origin, ['push', '-u', 'origin', 'feat/thing']);

    const elsewhere = tempRoot();
    const clone = path.join(elsewhere, 'narrow');
    git(elsewhere, ['clone', '--branch', 'feat/thing', git(origin, ['remote', 'get-url', 'origin']), clone]);

    // The fixture is only worth anything if the clone really has no local base branch.
    assert.equal(git(clone, ['branch', '--format=%(refname:short)']), 'feat/thing');
    assert.equal(defaultBranch(clone), 'main');
    assert.deepEqual(changedPaths(clone, 'main'), ['docs/new.md']);
  });
});
