import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const JUSTFILE = path.join(HERE, '..', 'justfile');
const FAKE_GH = path.join(HERE, 'helpers', 'fake-gh.js');
const hasJust = spawnSync('just', ['--version']).status === 0;

const ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_AUTHOR_NAME: 'Release Fixture',
  GIT_AUTHOR_EMAIL: 'fixture@waybill.test',
  GIT_COMMITTER_NAME: 'Release Fixture',
  GIT_COMMITTER_EMAIL: 'fixture@waybill.test',
};

const roots = [];
after(() => roots.forEach((r) => fs.rmSync(r, { recursive: true, force: true })));

function run(cmd, args, cwd, env = ENV) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', env });
  return { status: r.status, out: (r.stdout + r.stderr).trim(), stdout: r.stdout.trim() };
}

function git(cwd, ...args) {
  const r = run('git', args, cwd);
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.out}`);
  return r.stdout;
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

const manifest = (v) => `{\n  "name": "waybill",\n  "version": "${v}",\n  "scripts": {\n    "test": "node -e \\"console.log('# tests 3'); console.log('# pass 3'); console.log('# fail 0')\\""\n  }\n}\n`;
const plugin = (v) => `{\n  "name": "waybill",\n  "version": "${v}",\n  "description": "fixture"\n}\n`;

/**
 * A clone of a bare origin at v0.3.1, tagged, plus the given commits on main since, with a fake `gh`
 * stub on PATH that records its arguments and stdin.
 */
function fixture(subjectsSinceTag) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'waybill-release-')));
  roots.push(root);
  const origin = path.join(root, 'origin.git');
  const repo = path.join(root, 'repo');
  git(root, 'init', '-q', '--bare', '-b', 'main', origin);
  git(root, 'clone', '-q', origin, repo);
  write(path.join(repo, 'package.json'), manifest('0.3.1'));
  write(path.join(repo, '.claude-plugin', 'plugin.json'), plugin('0.3.1'));
  fs.copyFileSync(JUSTFILE, path.join(repo, 'justfile'));
  git(repo, 'add', '.');
  git(repo, 'commit', '-q', '-m', 'chore: release 0.3.1 (#9)');
  git(repo, 'tag', '-a', 'v0.3.1', '-m', 'waybill 0.3.1');
  for (const s of subjectsSinceTag) git(repo, 'commit', '-q', '--allow-empty', '-m', s);
  git(repo, 'push', '-q', '--follow-tags', 'origin', 'main');

  const bin = path.join(root, 'bin');
  const log = path.join(root, 'gh.log');
  write(path.join(bin, 'gh'), `#!/bin/sh\nexec node "${FAKE_GH}" "$@"\n`);
  fs.chmodSync(path.join(bin, 'gh'), 0o755);
  const env = {
    ...ENV,
    PATH: `${bin}:${process.env.PATH}`,
    FAKE_GH_LOG: log,
    FAKE_GH_STATE: path.join(root, 'gh-state.json'),
    FAKE_GH_ORIGIN: origin,
  };
  return { root, origin, repo, log, env };
}

const just = (fx, ...args) => run('just', args, fx.repo, fx.env);
const atOrigin = (fx, ref, file) => git(fx.origin, 'show', `${ref}:${file}`);

describe('just release-create-pr', { skip: !hasJust && 'just is not installed' }, () => {
  test('bumps both manifests on a release branch, pushes it, and opens its PR', () => {
    const fx = fixture(['feat: a thing (#10)', 'fix: a bug (#11)']);
    const r = just(fx, 'release-create-pr');
    assert.equal(r.status, 0, r.out);

    const branch = 'chore/release-0.4.0';
    assert.match(atOrigin(fx, branch, 'package.json'), /"version": "0\.4\.0"/);
    assert.match(atOrigin(fx, branch, '.claude-plugin/plugin.json'), /"version": "0\.4\.0"/);
    assert.equal(git(fx.origin, 'log', '-1', '--format=%s', branch), 'chore: release 0.4.0');
    assert.equal(git(fx.origin, 'rev-parse', `${branch}~1`), git(fx.origin, 'rev-parse', 'main'));

    const gh = fs.readFileSync(fx.log, 'utf8');
    assert.match(gh, /^pr create --base main --head chore\/release-0\.4\.0 --title chore: release 0\.4\.0 --body-file -$/m);
    assert.match(gh, /Merged since v0\.3\.1:\n\n- #11 fix: a bug\n- #10 feat: a thing\n/);
    assert.match(gh, /npm test — 3 tests, 3 pass, 0 fail/);

    assert.equal(fs.existsSync(path.join(fx.repo, '.worktrees', 'chore-release-0.4.0')), false);
    assert.equal(git(fx.repo, 'status', '--porcelain'), '');
  });

  test('infers patch when nothing since the last tag is a feature', () => {
    const fx = fixture(['fix: a bug (#11)', 'docs: words (#12)']);
    assert.equal(just(fx, 'release-create-pr').status, 0);
    assert.match(atOrigin(fx, 'chore/release-0.3.2', 'package.json'), /"version": "0\.3\.2"/);
  });

  test('infers major when a commit since the last tag is marked breaking', () => {
    const fx = fixture(['feat!: drop the old route (#13)']);
    assert.equal(just(fx, 'release-create-pr').status, 0);
    assert.match(atOrigin(fx, 'chore/release-1.0.0', 'package.json'), /"version": "1\.0\.0"/);
  });

  test('takes an explicit bump or version', () => {
    const fx = fixture(['feat: a thing (#10)']);
    assert.equal(just(fx, 'release-create-pr', 'patch').status, 0);
    git(fx.origin, 'rev-parse', '--verify', 'chore/release-0.3.2');
    assert.equal(just(fx, 'release-create-pr', '2.0.0').status, 0);
    git(fx.origin, 'rev-parse', '--verify', 'chore/release-2.0.0');
  });

  test('refuses a version that does not move forward, or when nothing has merged', () => {
    const fx = fixture(['feat: a thing (#10)']);
    const back = just(fx, 'release-create-pr', '0.3.1');
    assert.notEqual(back.status, 0);
    assert.match(back.out, /0\.3\.1 is not after 0\.3\.1/);

    const idle = fixture([]);
    const none = just(idle, 'release-create-pr');
    assert.notEqual(none.status, 0);
    assert.match(none.out, /nothing has merged since v0\.3\.1/);
    assert.equal(fs.existsSync(idle.log), false);
  });

  test('refuses to release when the tests fail, and leaves no branch behind', () => {
    const fx = fixture(['feat: a thing (#10)']);
    write(path.join(fx.repo, 'package.json'), manifest('0.3.1').replace(/"test": ".*"/, '"test": "node -e \\"process.exit(1)\\""'));
    git(fx.repo, 'commit', '-q', '-am', 'test: break the suite (#14)');
    git(fx.repo, 'push', '-q', 'origin', 'main');
    const r = just(fx, 'release-create-pr');
    assert.notEqual(r.status, 0);
    assert.equal(run('git', ['rev-parse', '--verify', 'chore/release-0.4.0'], fx.origin).status, 128);
    assert.equal(fs.existsSync(fx.log), false);
  });
});

describe('just release-tag', { skip: !hasJust && 'just is not installed' }, () => {
  test('tags the commit on main that set the version, and pushes the tag', () => {
    const fx = fixture(['feat: a thing (#10)']);
    write(path.join(fx.repo, 'package.json'), manifest('0.4.0'));
    write(path.join(fx.repo, '.claude-plugin', 'plugin.json'), plugin('0.4.0'));
    git(fx.repo, 'commit', '-q', '-am', 'chore: release 0.4.0 (#15)');
    const sha = git(fx.repo, 'rev-parse', 'HEAD');
    git(fx.repo, 'commit', '-q', '--allow-empty', '-m', 'fix: later (#16)');
    git(fx.repo, 'push', '-q', 'origin', 'main');

    const r = just(fx, 'release-tag');
    assert.equal(r.status, 0, r.out);
    assert.equal(git(fx.origin, 'rev-parse', 'v0.4.0^{commit}'), sha);
    assert.equal(git(fx.origin, 'cat-file', '-t', 'v0.4.0'), 'tag');
    assert.equal(git(fx.origin, 'tag', '-l', '--format=%(contents:subject)', 'v0.4.0'), 'waybill 0.4.0');

    const again = just(fx, 'release-tag');
    assert.notEqual(again.status, 0);
    assert.match(again.out, /v0\.4\.0 already exists/);
  });
});

describe('just release-merge-pr', { skip: !hasJust && 'just is not installed' }, () => {
  test('squash-merges the open release PR and deletes its branch from origin', () => {
    const fx = fixture(['feat: a thing (#10)']);
    assert.equal(just(fx, 'release-create-pr').status, 0);
    const r = just(fx, 'release-merge-pr');
    assert.equal(r.status, 0, r.out);

    assert.equal(git(fx.origin, 'log', '-1', '--format=%s', 'main'), 'chore: release 0.4.0 (#100)');
    assert.match(atOrigin(fx, 'main', 'package.json'), /"version": "0\.4\.0"/);
    assert.equal(run('git', ['rev-parse', '--verify', 'chore/release-0.4.0'], fx.origin).status, 128);
    assert.match(fs.readFileSync(fx.log, 'utf8'), /^pr merge 100 --squash$/m);
  });

  test('refuses when there is no open release PR, or more than one', () => {
    const fx = fixture(['feat: a thing (#10)']);
    const none = just(fx, 'release-merge-pr');
    assert.notEqual(none.status, 0);
    assert.match(none.out, /no open release PR/);

    assert.equal(just(fx, 'release-create-pr', 'patch').status, 0);
    assert.equal(just(fx, 'release-create-pr', 'minor').status, 0);
    const two = just(fx, 'release-merge-pr');
    assert.notEqual(two.status, 0);
    assert.match(two.out, /more than one open release PR: #100, #101/);
    assert.doesNotMatch(fs.readFileSync(fx.log, 'utf8'), /^pr merge/m);
  });
});

describe('just release', { skip: !hasJust && 'just is not installed' }, () => {
  test('opens the release PR, merges it, and tags the merge', () => {
    const fx = fixture(['feat: a thing (#10)', 'fix: a bug (#11)']);
    const r = just(fx, 'release');
    assert.equal(r.status, 0, r.out);

    const merge = git(fx.origin, 'rev-parse', 'main');
    assert.equal(git(fx.origin, 'log', '-1', '--format=%s', 'main'), 'chore: release 0.4.0 (#100)');
    assert.equal(git(fx.origin, 'rev-parse', 'v0.4.0^{commit}'), merge);
    assert.equal(run('git', ['rev-parse', '--verify', 'chore/release-0.4.0'], fx.origin).status, 128);
  });

  test('passes its bump through', () => {
    const fx = fixture(['feat: a thing (#10)']);
    assert.equal(just(fx, 'release', 'patch').status, 0);
    git(fx.origin, 'rev-parse', '--verify', 'v0.3.2');
  });

  test('stops at the first step that fails, merging and tagging nothing', () => {
    const fx = fixture([]);
    const r = just(fx, 'release');
    assert.notEqual(r.status, 0);
    assert.match(r.out, /nothing has merged since v0\.3\.1/);
    assert.equal(fs.existsSync(fx.log), false);
    assert.equal(git(fx.origin, 'tag', '-l'), 'v0.3.1');
  });
});
