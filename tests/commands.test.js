import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { BOOKABLE_IDS, LEGS } from '../src/legs.js';
import { BRIEF, ENTER_BAY, NEXT_LEG, RUN, renderBaySelect, renderSelect, renderWaybill } from '../src/waybill.js';
import { parseFrontmatter } from '../src/frontmatter.js';
import { loadBookings } from '../src/bookings.js';
import { addWorktree, cleanupAll, createRepo, git, tempRoot, writeFile } from './helpers/repo-fixture.js';

after(cleanupAll);

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const COMMANDS = path.join(ROOT, 'commands');
const BOOKINGS = path.join(ROOT, 'bookings');

/**
 * The command set Waybill claims to ship.
 *
 * It lives here rather than in a `commands` key in `.claude-plugin/plugin.json` deliberately, and
 * the reason was measured against a scratch install rather than assumed: with no key, `commands/`
 * is discovered by convention and everything resolves, nested files included; with a file-path
 * array (`"commands": ["./commands/top.md", "./commands/sub/nested.md"]`) the nested command stops
 * resolving entirely, which would silently unregister all four `commands/spec/*.md`. Not one
 * plugin manifest installed on this machine declares the key. A list the loader never reads still
 * gives this suite the second opinion it needs: a renamed or deleted command file fails against it
 * either way. `spec-phase-5.md` records the deviation.
 */
const DECLARED = [
  'bay.md',
  'brief.md',
  'cleanup.md',
  'doctor.md',
  'fleet.md',
  'help.md',
  'new.md',
  'next.md',
  'review.md',
  'spec/apply.md',
  'spec/archive.md',
  'spec/explore.md',
  'spec/propose.md',
  'status.md',
];

/**
 * Every `*.md` under `dir`, as slash-joined relative paths. The walk recurses because
 * `commands/spec/` is namespaced — a flat `readdirSync` would report the four vendored routing
 * commands as missing while they sit right there.
 *
 * @param {string} dir
 * @param {string} [prefix]
 * @returns {string[]} sorted
 */
function shipped(dir, prefix = '') {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => {
      const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) return shipped(path.join(dir, entry.name), rel);
      return entry.name.endsWith('.md') ? [rel] : [];
    })
    .sort();
}

/**
 * Why each of `files` is not a usable command file, if it is not.
 *
 * `description` is asserted rather than "it parses", because parsing is not a real check on its
 * own: a file with no frontmatter at all comes back as an empty map instead of throwing, so a
 * command whose fences were lost would pass a parse-only test and then install with no description.
 *
 * @param {string} dir
 * @param {string[]} files relative paths, as {@link shipped} returns them
 * @returns {string[]}
 */
function problems(dir, files) {
  const found = [];
  for (const rel of files) {
    const file = path.join(dir, ...rel.split('/'));
    let meta;
    try {
      ({ meta } = parseFrontmatter(fs.readFileSync(file, 'utf8'), rel));
    } catch (error) {
      // Already `<file>:<line>: <message>` — the parser names its own source.
      found.push(error.message);
      continue;
    }
    if (!meta.description) found.push(`${rel}: frontmatter names no description`);
  }
  return found;
}

/**
 * A throwaway copy of the shipped command tree, so the negative cases below break a real directory
 * rather than asserting against a hand-built one that never resembled the product.
 *
 * @returns {string} the copied `commands/` directory
 */
function scratch() {
  const dir = path.join(tempRoot(), 'commands');
  for (const rel of DECLARED) {
    const target = path.join(dir, ...rel.split('/'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(COMMANDS, ...rel.split('/')), target);
  }
  return dir;
}

const readJson = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));

describe('the shipped command set', () => {
  it('agrees with the declared set in both directions', () => {
    assert.deepEqual(shipped(COMMANDS), DECLARED);
  });

  it('gives every command file frontmatter with a description', () => {
    assert.deepEqual(problems(COMMANDS, DECLARED), []);
  });

  it('notices a declared command file that was renamed', () => {
    const dir = scratch();
    fs.renameSync(path.join(dir, 'status.md'), path.join(dir, 'position.md'));

    const found = shipped(dir);
    assert.equal(found.includes('status.md'), false);
    assert.notDeepEqual(found, DECLARED);
  });

  it('notices a command file shipped without being declared', () => {
    const dir = scratch();
    writeFile(path.join(dir, 'stray.md'), '---\ndescription: "stray"\n---\n');

    assert.notDeepEqual(shipped(dir), DECLARED);
  });

  it('rejects a command file that lost its frontmatter fences entirely', () => {
    const dir = scratch();
    writeFile(path.join(dir, 'status.md'), '# Waybill: status\n\nno frontmatter here\n');

    assert.deepEqual(problems(dir, DECLARED), ['status.md: frontmatter names no description']);
  });

  it('rejects a command file whose frontmatter does not parse', () => {
    const dir = scratch();
    writeFile(
      path.join(dir, 'status.md'),
      '---\ndescription: "one"\ndescription: "two"\n---\nbody\n',
    );

    assert.deepEqual(problems(dir, DECLARED), ['status.md:3: duplicate key `description`']);
  });

  it('spells the plugin root the one way Claude Code actually substitutes', () => {
    // `${CLAUDE_PLUGIN_ROOT}` is not an environment variable and never reaches bash as one.
    // Claude Code rewrites the literal out of the command body first, matching `${CLAUDE_PLUGIN_ROOT}`
    // or a bare `$CLAUDE_PLUGIN_ROOT` and nothing else. So a defensive `${CLAUDE_PLUGIN_ROOT:-}` is
    // the one spelling guaranteed to fail: the rewrite skips it for want of an exact match, bash
    // finds no such variable, expands it to nothing, and the test collapses to `[ -f /src/cli.js ]`.
    // Every command then reports an unset root on a plugin that is installed and working.
    //
    // The sweep covers every line that is *not* inside an HTML comment, rather than only the
    // lines beginning `` !` ``: the rewrite is over the whole command body, so a root named in a
    // Task section — `next.md` names one, in the command it tells the session to re-run — is
    // substituted on exactly the same terms and breaks on exactly the same misspelling. HTML
    // comments are the one exclusion, because they are where the broken spelling is deliberately
    // written out and explained; a sweep that flagged those would delete its own documentation.
    const offenders = [];
    for (const rel of DECLARED) {
      const source = fs.readFileSync(path.join(COMMANDS, ...rel.split('/')), 'utf8');
      let inComment = false;
      source.split('\n').forEach((line, i) => {
        if (line.includes('<!--')) inComment = true;
        const commented = inComment;
        if (line.includes('-->')) inComment = false;
        if (commented) return;
        for (const [found] of line.matchAll(/\$\{CLAUDE_PLUGIN_ROOT[^}]*\}/g)) {
          if (found !== '${CLAUDE_PLUGIN_ROOT}') offenders.push(`${rel}:${i + 1}: ${found}`);
        }
      });
    }
    assert.deepEqual(offenders, []);
  });

  it('keeps the vendored routing commands byte-identical to what they encode', () => {
    // The whole point of vendoring is that the `model:`/`effort:` frontmatter *is* the routing.
    // A copy that quietly lost it would still parse and still install.
    const routing = {
      'spec/apply.md': { model: 'inherit', effort: undefined },
      'spec/archive.md': { model: 'sonnet', effort: 'low' },
      'spec/explore.md': { model: 'opus', effort: 'high' },
      'spec/propose.md': { model: 'opus', effort: 'high' },
    };
    for (const [rel, expected] of Object.entries(routing)) {
      const source = fs.readFileSync(path.join(COMMANDS, ...rel.split('/')), 'utf8');
      const { meta } = parseFrontmatter(source, rel);
      assert.equal(meta.model, expected.model, rel);
      assert.equal(meta.effort, expected.effort, rel);
      assert.match(source, /\$ARGUMENTS/, `${rel} lost its argument line`);
    }
  });

  it('stops each routing command when its `opsx:*` skill cannot be resolved, rather than substituting', () => {
    // `openspec init` with only OpenCode selected leaves `openspec/` and `.opencode/skills/` but no
    // Claude Code commands, so the `openspec/` guard passes and the leg dies mid-flight on
    // `Unknown skill`. The guard has to name the verb it needs and the init that writes it.
    for (const verb of ['apply', 'archive', 'explore', 'propose']) {
      const source = fs.readFileSync(path.join(COMMANDS, 'spec', `${verb}.md`), 'utf8');
      const line = source.split('\n').find((text) => text.includes(`\`opsx:${verb}\` cannot be resolved`));
      assert.ok(line, `spec/${verb}.md has no unresolvable-skill guard`);
      assert.ok(line.includes('openspec init --tools claude'), line);
      assert.ok(line.includes('.opencode/skills/openspec-'), line);
      assert.match(line, /stop/i, line);
      assert.match(line, /similarly named/i, line);
    }
  });

  it('runs `new` at the model and effort the brainstorm booking names, and nothing else at any', () => {
    // `new` is the one command whose waybill is for *this* session, and a session cannot switch its
    // own model — so it declares one, and the value has to be the booking's. The booking is the
    // off-route brainstorm, not a leg: `new` runs the brainstorm in-session. Asserted against the
    // booking's parsed frontmatter rather than against `opus`/`high`: rebook the brainstorm to
    // sonnet and this reports that the command disagrees, which is the failure worth having. A
    // literal would simply be a second place to state the same routing, free to drift from it.
    const meta = (dir, rel) =>
      parseFrontmatter(fs.readFileSync(path.join(dir, ...rel.split('/')), 'utf8'), rel).meta;

    const booking = meta(BOOKINGS, 'ideation-brainstorm.md');
    assert.ok(booking.model, 'the brainstorm booking names no model, so the pin below asserts nothing');
    assert.equal(meta(COMMANDS, 'new.md').model, booking.model);
    assert.equal(meta(COMMANDS, 'new.md').effort, booking.effort);

    // The inversion is half the requirement: every other command's waybill is for the *next*
    // session, so declaring a model there would silently override the booking's own choice.
    for (const rel of DECLARED.filter((name) => name !== 'new.md' && !name.startsWith('spec/'))) {
      assert.equal(meta(COMMANDS, rel).model, undefined, `${rel} declares a model`);
      assert.equal(meta(COMMANDS, rel).effort, undefined, `${rel} declares an effort`);
    }
  });

  it('keys `next`\'s one exception to the verbatim rule on the heading the renderer emits', () => {
    // Two files now state the same routing, and `renderSelect`'s own doc comment records why that
    // is dangerous: reword the heading and the selection prompt silently turns off, with no error
    // anywhere. So the command file is asserted against the literal the renderer *actually*
    // produces rather than against a second hand-typed copy of it — a copy is simply a second
    // place to state one fact, free to drift from the first.
    //
    // An empty fleet is not a state `renderSelect` is ever called in; it is the cheapest way to
    // get the heading out of it with no synthetic `Inference` to build, because `docketBlock`
    // renders the heading alone when there are no dockets to list under it.
    const heading = renderSelect('main', [])
      .split('\n')
      .find((line) => line.endsWith(':'));
    assert.ok(heading, 'renderSelect emits no heading line for the command file to key on');

    const source = fs.readFileSync(path.join(COMMANDS, 'next.md'), 'utf8');
    assert.ok(source.includes(heading), `commands/next.md does not branch on \`${heading}\``);

    // The rule the exception is carved out of is the other half of the requirement. A file that
    // grew the branch but lost `verbatim` would satisfy the check above while paraphrasing every
    // ordinary waybill — which is the failure the single unconditional rule exists to prevent.
    assert.match(source, /\*\*verbatim\*\*/, 'commands/next.md no longer states the verbatim rule');
  });

  it('declares AskUserQuestion on `next`\'s allowed-tools line, since the list is restrictive', () => {
    // `allowed-tools` is an allowlist, not a hint: a tool left off it is unavailable, and the
    // silence is total — the prompt simply never happens and the session carries on as though
    // asking had not been part of the instruction. Asserted through the parser rather than by
    // grepping the file, because the parser only ever reads the frontmatter block, so this cannot
    // be satisfied by the tool name appearing in the prose that explains it.
    const { meta } = parseFrontmatter(
      fs.readFileSync(path.join(COMMANDS, 'next.md'), 'utf8'),
      'next.md',
    );
    assert.match(meta['allowed-tools'] ?? '', /\bAskUserQuestion\b/);
  });

  it('keys `next`\'s switch-and-run rules on the literals the renderer exports', () => {
    // The same guard as the SELECT heading above, for the same reason: a line the renderer rewords
    // and the command file still names is a rule that silently never fires.
    const source = fs.readFileSync(path.join(COMMANDS, 'next.md'), 'utf8');
    for (const literal of [ENTER_BAY, RUN, NEXT_LEG]) {
      assert.ok(source.includes(`\`${literal}`), `commands/next.md does not key on \`${literal}\``);
    }
  });

  it('declares EnterWorktree, Skill and SlashCommand on `next`\'s allowed-tools line', () => {
    // Restrictive for the reason the AskUserQuestion case gives: undeclared, the switch into the bay
    // and the leg's command simply never happen. SlashCommand as well as Skill because a booking
    // may name either, which is why `new.md` declares both.
    const { meta } = parseFrontmatter(
      fs.readFileSync(path.join(COMMANDS, 'next.md'), 'utf8'),
      'next.md',
    );
    for (const tool of ['EnterWorktree', 'Skill', 'SlashCommand']) {
      assert.match(meta['allowed-tools'] ?? '', new RegExp(`\\b${tool}\\b`), tool);
    }
  });

  it('asks the CLI for markdown in `next` and `bay`, the re-run after selection included', () => {
    // The fences have to come from the tool, where a golden pins them, rather than from a session
    // reformatting plain text — so both waybill-showing commands must request them.
    const source = (rel) => fs.readFileSync(path.join(COMMANDS, rel), 'utf8');
    assert.ok(source('next.md').includes('cli.js" next --markdown'));
    assert.ok(source('next.md').includes('next --markdown <branch>'));
    assert.ok(source('bay.md').includes('cli.js" bay --markdown'));
    assert.ok(source('bay.md').includes(`bay --markdown '<branch>'`), 'the re-run after the branch menu');
    assert.equal(source('new.md').includes('--markdown'), false, '`new` rejects the option');
  });

  it('tells `new` to run only the last command line, and never /clear, /model or /effort', () => {
    // Read literally against the command list, a session could run `/clear` — erasing its own
    // instruction — or `/model`, which changes the operator's default for every later session.
    const source = fs.readFileSync(path.join(COMMANDS, 'new.md'), 'utf8');
    assert.match(source, /only the last/);
    for (const command of ['/clear', '/model', '/effort']) {
      assert.ok(source.includes(`\`${command}\``), `new.md does not name ${command}`);
    }
  });

  it('tells `new` the /waybill:bay handoff is for after the brainstorm, not to be run now', () => {
    // The handoff renders outside the `NEXT:` block precisely so "run only the last of them"
    // cannot reach it, but the Task text is the other half of that guard: a session that reads
    // the block bottom-up and cuts the branch first skips the conversation the branch is named
    // after, and no assertion on the CLI's output can catch that.
    const source = fs.readFileSync(path.join(COMMANDS, 'new.md'), 'utf8');
    assert.match(source, /AFTER THE BRAINSTORM/);
    assert.ok(source.includes('`/waybill:bay`'), 'new.md never names the handoff command');
  });

  it('records in `new.md` that proposing a branch name inverts the rule `bay.md` states', () => {
    // The Full tier has `new` propose a concrete name; `commands/bay.md` tells the model never to
    // invent one. Both are deliberate, and the only thing stopping a later reader from "fixing"
    // the inversion as a bug is this note — so the note is pinned, not merely written.
    const source = fs.readFileSync(path.join(COMMANDS, 'new.md'), 'utf8');
    const rule = fs.readFileSync(path.join(COMMANDS, 'bay.md'), 'utf8');
    assert.match(rule, /Do not invent a branch/, 'the rule `new.md` claims to invert moved');
    assert.match(source, /commands\/bay\.md/, 'new.md does not point at the rule it inverts');
    assert.match(source, /<branch>/, 'new.md does not name the placeholder it falls back to');
  });

  it('points no command file at the removed "then run:" handover line', () => {
    for (const rel of ['new.md', 'next.md', 'bay.md']) {
      const source = fs.readFileSync(path.join(COMMANDS, rel), 'utf8');
      assert.equal(/then run:/.test(source), false, rel);
    }
  });
});

/**
 * The one `` ! `` line a command file runs, as the text between its backticks.
 *
 * HTML comments are skipped for the reason the spelling sweep above skips them: they are where a
 * line is quoted to be explained, and extracting one of those would test the documentation.
 *
 * @param {string} rel
 * @returns {string}
 */
function bangLine(rel) {
  let inComment = false;
  for (const line of fs.readFileSync(path.join(COMMANDS, ...rel.split('/')), 'utf8').split('\n')) {
    if (line.includes('<!--')) inComment = true;
    const commented = inComment;
    if (line.includes('-->')) inComment = false;
    if (!commented && line.startsWith('!`') && line.endsWith('`')) return line.slice(2, -1);
  }
  throw new Error(`${rel} has no \`!\` line`);
}

/**
 * Run a command file's `` ! `` line the way Claude Code does: both placeholders rewritten out of
 * the text first, then the result handed to a shell.
 *
 * The environment is built rather than inherited. `bay --list` reads the tmux window and the shell
 * history it runs under, so an inherited `TMUX` or `HOME` would let the developer's own terminal
 * reorder the menu this asserts on.
 *
 * @param {string} rel
 * @param {string} args what `$ARGUMENTS` is replaced with
 * @param {string} cwd
 * @returns {import('node:child_process').SpawnSyncReturns<string>}
 */
function runBang(rel, args, cwd) {
  const script = bangLine(rel)
    .replaceAll('${CLAUDE_PLUGIN_ROOT}', ROOT)
    .replaceAll('$ARGUMENTS', args);
  return spawnSync('bash', ['-c', script], {
    cwd,
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH,
      HOME: tempRoot(),
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_SYSTEM: '/dev/null',
    },
  });
}

describe('`/waybill:next` with and without an argument', () => {
  it('routes an empty argument to `next --markdown` and anything else to `next --markdown <arg>`', () => {
    const line = bangLine('next.md');
    assert.match(line, /if \[ -z "\$ARGUMENTS" \]; then node "\$\{CLAUDE_PLUGIN_ROOT\}\/src\/cli\.js" next --markdown 2>&1/);
    assert.match(line, /else node "\$\{CLAUDE_PLUGIN_ROOT\}\/src\/cli\.js" next --markdown "\$ARGUMENTS"/);
    assert.match(line, /^if \[ -f "\$\{CLAUDE_PLUGIN_ROOT\}\/src\/cli\.js" \]; then /);
  });

  it('actually runs: an empty argument answers for the one docket and moves nobody', () => {
    const repo = createRepo();
    addWorktree(repo, 'feat/thing');

    const result = runBang('next.md', '', repo);

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, new RegExp(`^\`\`\`text\\nfeat\\/thing · leg 2 of ${LEGS.length} \\(ideate\\)$`, 'm'));
    assert.equal(result.stdout.includes(ENTER_BAY), false);
  });

  it('actually runs: a pasted `feat/thing/ideate` enters the bay and runs the leg', () => {
    const repo = createRepo();
    const bay = addWorktree(repo, 'feat/thing');

    const result = runBang('next.md', 'feat/thing/ideate', repo);

    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.startsWith(`${ENTER_BAY} ${bay}\n\n${RUN} /ideation:ideation`), result.stdout);
  });

  it("actually runs: an argument with a quote in it reaches the CLI as one word", () => {
    const repo = createRepo();

    const result = runBang('next.md', "feat/it's", repo);

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /no bay for feat\/it's/);
  });
});

describe('`/waybill:brief`', () => {
  const source = () => fs.readFileSync(path.join(COMMANDS, 'brief.md'), 'utf8');

  it('declares the tool that writes the brief, since the list is restrictive', () => {
    const { meta } = parseFrontmatter(source(), 'brief.md');
    assert.deepEqual(
      (meta['allowed-tools'] ?? '').split(',').map((tool) => tool.trim()),
      ['Bash(node:*)', 'Bash(test:*)', 'Bash(echo:*)', 'Write'],
    );
  });

  it('declares no model and no effort: the session holding the conversation writes the brief', () => {
    const { meta } = parseFrontmatter(source(), 'brief.md');
    assert.equal(meta.model, undefined);
    assert.equal(meta.effort, undefined);
  });

  it('keys its Task on the literals the verb prints', () => {
    for (const literal of ['WRITE TO:', 'GUIDANCE:', 'NOTHING TO BRIEF:', 'waybill: exited']) {
      assert.ok(source().includes(literal), `commands/brief.md does not key on \`${literal}\``);
    }
  });

  it('routes an empty argument to `brief` and anything else to `brief <arg>`', () => {
    const line = bangLine('brief.md');
    assert.match(line, /^if \[ -f "\$\{CLAUDE_PLUGIN_ROOT\}\/src\/cli\.js" \]; then /);
    assert.match(line, /if \[ -z "\$ARGUMENTS" \]; then node "\$\{CLAUDE_PLUGIN_ROOT\}\/src\/cli\.js" brief 2>&1/);
    assert.match(line, /else node "\$\{CLAUDE_PLUGIN_ROOT\}\/src\/cli\.js" brief "\$ARGUMENTS" 2>&1/);
  });

  it('actually runs: the lines the Task keys on are the lines the verb prints', () => {
    const repo = createRepo();
    const bay = addWorktree(repo, 'feat/thing');

    const result = runBang('brief.md', 'feat/thing', repo);

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^BRIEF FOR: ideate\nWRITE TO: .*\nGUIDANCE: ./);
    assert.ok(result.stdout.includes(`WRITE TO: ${bay}`), result.stdout);
  });
});

describe('`/spec:propose` and the context its RUN line carries', () => {
  // The specify leg's RUN line hands `/spec:propose` the brief and the inferred facts, not a
  // change description: the description lives in the brief and in the ideation directory. A
  // command that took `$ARGUMENTS` as the description alone stopped at an empty request.
  const source = () => fs.readFileSync(path.join(COMMANDS, 'spec', 'propose.md'), 'utf8');

  it('reads the brief first when the arguments carry one', () => {
    assert.ok(source().includes('`Brief: <path>`'), 'commands/spec/propose.md never names the brief field');
  });

  it("reads the ideation directory's contract and spec as the change to propose", () => {
    for (const literal of ['`ideation <dir>`', '`contract.md`', '`spec.md`', '`spec-phase-*.md`']) {
      assert.ok(source().includes(literal), `commands/spec/propose.md does not name ${literal}`);
    }
  });

  it('asks only when there is no description, no brief and no ideation directory', () => {
    assert.match(source(), /only when .*no description.*no brief.*no ideation directory/is);
  });
});

describe('the brief triggers in `next` and `bay`', () => {
  const source = (rel) => fs.readFileSync(path.join(COMMANDS, rel), 'utf8');

  for (const rel of ['next.md', 'bay.md']) {
    it(`keys \`${rel}\`'s brief prompt on the literal the renderer exports`, () => {
      assert.ok(source(rel).includes(`\`${BRIEF}`), `commands/${rel} does not key on \`${BRIEF}\``);
      assert.ok(source(rel).includes('/waybill:brief'), `commands/${rel} never names what a yes invokes`);
    });
  }

  it('has `next` write the brief after a run-mode leg, and treat nothing-to-brief as ordinary', () => {
    assert.ok(source('next.md').includes('NOTHING TO BRIEF:'));
  });

  it('names `/waybill:brief` on the help command\'s page', () => {
    assert.ok(source('help.md').includes('/waybill:brief'));
  });
});

describe('`/waybill:bay` with and without a branch', () => {
  it('routes an empty argument to `bay --list` and a named branch to `bay --markdown <branch>`', () => {
    // Each invocation is matched up to its last argument and no further, so a redirect or `||`
    // appended after it — the shape the exit-guard change gives every `!` line — still passes.
    const line = bangLine('bay.md');
    assert.match(line, /if \[ -z "\$ARGUMENTS" \]; then \{ node "\$\{CLAUDE_PLUGIN_ROOT\}\/src\/cli\.js" bay --list\b/);
    assert.match(line, /else node "\$\{CLAUDE_PLUGIN_ROOT\}\/src\/cli\.js" bay --markdown "\$ARGUMENTS"/);
    // The plugin-root guard is still the outermost test, so a broken install reports itself once
    // rather than once per branch of the argument test.
    assert.match(line, /^if \[ -f "\$\{CLAUDE_PLUGIN_ROOT\}\/src\/cli\.js" \]; then /);
    assert.match(line, /else echo "waybill: CLAUDE_PLUGIN_ROOT is unset/);
  });

  it('actually runs: an empty argument prints the branch menu and exits 0', () => {
    const repo = createRepo();
    git(repo, ['branch', 'feat/picked']);

    const result = runBang('bay.md', '', repo);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.match(result.stdout, /^SELECT A BRANCH:\n {2}feat\/picked · no bay\n/);
  });

  it('marks only the argument-less run as a menu to ask from, so `--list` is shown and not asked', () => {
    const repo = createRepo();
    git(repo, ['branch', 'feat/picked']);

    const asked = runBang('bay.md', '', repo);
    const listed = runBang('bay.md', '--list', repo);

    assert.match(asked.stdout, /^SELECT A BRANCH:\n/);
    assert.match(asked.stdout, /\nASK WHICH BRANCH\n$/);
    assert.match(listed.stdout, /^SELECT A BRANCH:\n/);
    assert.doesNotMatch(listed.stdout, /ASK WHICH BRANCH/);
    assert.ok(
      fs.readFileSync(path.join(COMMANDS, 'bay.md'), 'utf8').includes('`ASK WHICH BRANCH`'),
      'commands/bay.md does not key the menu on `ASK WHICH BRANCH`',
    );
  });

  it('actually runs: a named branch still cuts its bay', () => {
    const repo = createRepo();

    const result = runBang('bay.md', 'feat/named', repo);

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^bay created at /);
  });

  it('keys the branch menu on the heading and the empty answer the renderer actually emits', () => {
    // Asserted against the renderer's output rather than a hand-typed copy, for the reason the
    // `next` check above gives: reword the heading and the prompt silently turns off.
    const heading = renderBaySelect('main', [{ branch: 'feat/x', bay: null, remote: false, isNew: false, reason: null }])
      .split('\n')
      .find((line) => line.endsWith(':'));
    const empty = renderBaySelect('main', []).split(' — ')[0].replace(/ main$/, '');

    const source = fs.readFileSync(path.join(COMMANDS, 'bay.md'), 'utf8');
    assert.ok(heading && source.includes(heading), `commands/bay.md does not branch on \`${heading}\``);
    assert.ok(source.includes(empty), `commands/bay.md does not branch on \`${empty}\``);
    assert.match(source, /\*\*verbatim\*\*/, 'commands/bay.md no longer states the verbatim rule');
  });

  it('gives the branch menu a description for every status a row can carry', () => {
    // Taken from the renderer, so a new status cannot ship without the prompt knowing what to say.
    const rows = [
      { branch: 'feat/a', bay: null, remote: false, isNew: false, reason: null },
      { branch: 'feat/b', bay: null, remote: false, isNew: true, reason: null },
      { branch: 'feat/c', bay: null, remote: true, isNew: false, reason: null },
    ];
    const statuses = renderBaySelect('main', rows)
      .split('\n')
      .filter((line) => line.includes(' · '))
      .map((line) => line.split(' · ')[1]);

    const source = fs.readFileSync(path.join(COMMANDS, 'bay.md'), 'utf8');
    for (const status of statuses) {
      // Markdown wraps anywhere, so the words may be split across lines.
      const marked = new RegExp(`row\\s+marked\\s+\`${status.replace(/ /g, '\\s+')}\``);
      assert.match(source, marked, `commands/bay.md does not describe \`${status}\``);
    }
  });

  it('declares on `bay`\'s allowed-tools line what it asks with, moves with and invokes with, and nothing beyond', () => {
    // `Skill` and `SlashCommand` by name as well as in the list: without them a "yes" to the brief
    // prompt does nothing, silently, on the one handoff that carries the brainstorm.
    const { meta } = parseFrontmatter(fs.readFileSync(path.join(COMMANDS, 'bay.md'), 'utf8'), 'bay.md');
    assert.deepEqual(
      (meta['allowed-tools'] ?? '').split(',').map((tool) => tool.trim()),
      ['Bash(node:*)', 'Bash(test:*)', 'Bash(echo:*)', 'AskUserQuestion', 'EnterWorktree', 'Skill', 'SlashCommand'],
    );
    for (const tool of ['Skill', 'SlashCommand']) {
      assert.match(meta['allowed-tools'] ?? '', new RegExp(`\\b${tool}\\b`), tool);
    }
  });

  it('keys the move into the bay on the literal the CLI prints', () => {
    const source = fs.readFileSync(path.join(COMMANDS, 'bay.md'), 'utf8');
    assert.ok(source.includes(ENTER_BAY), `commands/bay.md does not act on \`${ENTER_BAY}\``);
  });

  it('runs no leg: `/waybill:brief` is the one command `bay` may invoke', () => {
    // `Skill` is on the line for the brief, so "the move happens, the leg does not" rests on the Task.
    const source = fs.readFileSync(path.join(COMMANDS, 'bay.md'), 'utf8');
    assert.ok(
      source.includes('`/waybill:brief` is the one command you may invoke here'),
      'commands/bay.md no longer limits what it invokes to `/waybill:brief`',
    );
  });

  it('shows the branch as optional in the argument hint', () => {
    const { meta } = parseFrontmatter(fs.readFileSync(path.join(COMMANDS, 'bay.md'), 'utf8'), 'bay.md');
    assert.match(meta['argument-hint'] ?? '', /^\[/);
  });
});

describe('the plugin manifest', () => {
  it('is valid JSON naming the plugin', () => {
    const plugin = readJson('.claude-plugin/plugin.json');
    assert.equal(plugin.name, 'waybill');
    assert.ok(plugin.description, 'plugin.json has no description');
    assert.ok(Array.isArray(plugin.keywords) && plugin.keywords.length > 0);
  });

  it('carries the same name and version as package.json, so an install cannot report two', () => {
    const plugin = readJson('.claude-plugin/plugin.json');
    const pkg = readJson('package.json');
    assert.equal(plugin.name, pkg.name);
    assert.equal(plugin.version, pkg.version);
  });

  it('declares no `commands` key — the loader discovers commands/ by convention', () => {
    assert.equal(readJson('.claude-plugin/plugin.json').commands, undefined);
  });
});

/**
 * The shipped bookings, copied to a throwaway directory so a swap can be applied to them without
 * touching the developer's checkout.
 *
 * @returns {string} the copied `bookings/` directory
 */
function scratchBookings() {
  const dir = path.join(tempRoot(), 'bookings');
  fs.mkdirSync(dir, { recursive: true });
  for (const entry of fs.readdirSync(BOOKINGS).filter((name) => name.endsWith('.md'))) {
    fs.copyFileSync(path.join(BOOKINGS, entry), path.join(dir, entry));
  }
  return dir;
}

describe('the worked alternative binding in examples/', () => {
  // Nothing under `examples/` is on any load path — `loadBookings` only ever reads `bookings/` —
  // so a typo in `leg`, `argument`, or the stamp would surface for the first time on the
  // operator who followed the README and overwrote their working booking with it.
  it('loads as a drop-in replacement for the execute booking', () => {
    const dir = scratchBookings();
    fs.copyFileSync(
      path.join(ROOT, 'examples', 'superpowers-execute.md'),
      path.join(dir, 'openspec-execute.md'),
    );

    const bookings = loadBookings(dir, { knownLegs: BOOKABLE_IDS });
    const booking = bookings.get('execute');
    assert.ok(booking, 'the swapped booking does not bind the execute leg');
    assert.equal(booking.command, 'superpowers:subagent-driven-development');
    assert.equal(bookings.size, fs.readdirSync(dir).length, 'the swap left a leg unbound');
  });

  it('renders a waybill naming the skill with no argument appended', () => {
    const dir = scratchBookings();
    fs.copyFileSync(
      path.join(ROOT, 'examples', 'superpowers-execute.md'),
      path.join(dir, 'openspec-execute.md'),
    );
    const booking = loadBookings(dir, { knownLegs: BOOKABLE_IDS }).get('execute');

    // `changeId` is deliberately non-null: `argument: none` is the only thing keeping it off the
    // end of a skill name that takes no argument.
    const waybill = renderWaybill({
      leg: 'execute',
      index: 4,
      completed: ['bay', 'ideate', 'specify'],
      skipped: [],
      booking,
      branch: 'feat/thing',
      changeId: 'add-thing',
      warnings: [],
    });

    assert.match(waybill, /^superpowers:subagent-driven-development$/m);
    assert.equal(waybill.includes('subagent-driven-development add-thing'), false);
  });
});

describe('criterion 7: zero dependencies and no build step', () => {
  const pkg = readJson('package.json');

  it('declares no dependencies of any kind', () => {
    assert.deepEqual(Object.keys(pkg.dependencies ?? {}), []);
    assert.deepEqual(Object.keys(pkg.devDependencies ?? {}), []);
  });

  it('declares no build script', () => {
    assert.equal((pkg.scripts ?? {}).build, undefined);
  });

  it('exactly one script', () => {
    assert.deepEqual(Object.keys(pkg.scripts ?? {}), ['test']);
  });

  it('points both bin names at one executable shim that exists', () => {
    assert.equal(pkg.bin.waybill, 'bin/waybill');
    assert.equal(pkg.bin.wyb, 'bin/waybill');
    const shim = path.join(ROOT, pkg.bin.waybill);
    assert.equal(fs.existsSync(shim), true);
    assert.notEqual(fs.statSync(shim).mode & 0o111, 0, 'bin/waybill is not executable');
  });

  it('keeps argument parsing out of the shim, so it cannot drift from the CLI', () => {
    const shim = fs.readFileSync(path.join(ROOT, 'bin', 'waybill'), 'utf8');
    assert.match(shim, /^#!\/usr\/bin\/env node$/m);
    assert.match(shim, /run\(process\.argv\.slice\(2\)\)/);
  });

  it('actually runs: `waybill --help` exits 0 and prints the usage banner', () => {
    // Reading the shim's text cannot catch a broken import path or a throw on load — the file
    // would still contain both lines above and still be dead on arrival for anyone who ran it.
    const result = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'waybill'), '--help'], {
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^Usage: waybill <command> \[options\]$/m);
    assert.match(result.stdout, /^ {2}status +Where this docket stands, without the waybill$/m);
  });
});
