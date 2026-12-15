// A stand-in for `gh`, just enough of GitHub for the release recipes: `pr create`, `pr list`,
// `pr merge --squash` (a real squash merge into the bare origin) and `pr view --json state`.
// Every call is appended to FAKE_GH_LOG, with stdin after `pr create`. PRs live in FAKE_GH_STATE.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const { FAKE_GH_LOG: log, FAKE_GH_STATE: stateFile, FAKE_GH_ORIGIN: origin } = process.env;
const args = process.argv.slice(2);
const flag = (name) => args[args.indexOf(name) + 1];
const state = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : { next: 100, prs: [] };
const save = () => fs.writeFileSync(stateFile, JSON.stringify(state));
const find = (n) => state.prs.find((p) => p.number === Number(n));

fs.appendFileSync(log, `${args.join(' ')}\n`);
const [noun, verb] = args;
if (noun !== 'pr') fail();

if (verb === 'create') {
  fs.appendFileSync(log, fs.readFileSync(0, 'utf8'));
  const pr = { number: state.next++, head: flag('--head'), title: flag('--title'), state: 'OPEN' };
  state.prs.push(pr);
  save();
  console.log(`https://example.test/pull/${pr.number}`);
} else if (verb === 'list') {
  // `--author`, `--search` and the like send real gh through GitHub's search API, which indexes a
  // new PR only after a delay. Modelled as never: a recipe that filters that way cannot see the PR
  // it opened a moment ago, which is how `just release` failed against GitHub.
  const searched = ['--author', '--search', '--label', '--assignee'].some((f) => args.includes(f));
  const open = searched ? [] : state.prs.filter((p) => p.state === 'OPEN');
  console.log(JSON.stringify(open.map((p) => ({ number: p.number, headRefName: p.head }))));
} else if (verb === 'merge') {
  const pr = find(args[2]);
  if (!pr || pr.state !== 'OPEN') fail(`#${args[2]} is not open`);
  const dir = fs.mkdtempSync(path.join(path.dirname(stateFile), 'merge-'));
  const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' });
  git('clone', '-q', origin, '.');
  git('merge', '-q', '--squash', `origin/${pr.head}`);
  git('commit', '-q', '-m', `${pr.title} (#${pr.number})`);
  git('push', '-q', 'origin', 'main');
  fs.rmSync(dir, { recursive: true, force: true });
  pr.state = 'MERGED';
  save();
} else if (verb === 'view') {
  const pr = find(args[2]) ?? fail(`no PR #${args[2]}`);
  console.log(JSON.stringify({ state: pr.state }));
} else {
  fail();
}

function fail(message = `fake gh does not do: ${args.join(' ')}`) {
  console.error(message);
  process.exit(1);
}
