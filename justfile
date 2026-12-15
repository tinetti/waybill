default:
    @just --list

# Cut a release end to end: open the release PR, merge it, tag the merge. Stops at the first step that fails
release bump="": (release-create-pr bump) release-merge-pr release-tag

# Open the release PR: bump both manifests to the next version (inferred from the commits since the last tag unless `bump` is major, minor, patch or X.Y.Z), on a fresh branch off origin/main, tests green
release-create-pr bump="":
    #!/usr/bin/env bash
    set -euo pipefail
    git fetch -q --tags origin
    last=$(git describe --tags --abbrev=0 --match 'v[0-9]*' origin/main)
    subjects=$(git log --format=%s "$last..origin/main")
    if [ -z "$subjects" ]; then echo "release: nothing has merged since $last" >&2; exit 1; fi
    current=$(git show origin/main:package.json | node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0, "utf8")).version)')

    bump="{{bump}}"
    if [ -z "$bump" ]; then
      if grep -qE '^[a-z]+(\([^)]*\))?!:' <<<"$subjects"; then bump=major
      elif grep -qE '^feat(\([^)]*\))?:' <<<"$subjects"; then bump=minor
      else bump=patch; fi
    fi
    next=$(node -e '
      const [cur, bump] = process.argv.slice(1);
      const parse = (s) => (/^\d+\.\d+\.\d+$/.test(s) ? s.split(".").map(Number) : null);
      const [ma, mi, pa] = parse(cur);
      const next = { major: [ma + 1, 0, 0], minor: [ma, mi + 1, 0], patch: [ma, mi, pa + 1] }[bump] ?? parse(bump);
      if (!next) { console.error(`release: ${bump} is not major, minor, patch or X.Y.Z`); process.exit(1); }
      if ((next[0] - ma || next[1] - mi || next[2] - pa) <= 0) { console.error(`release: ${next.join(".")} is not after ${cur}`); process.exit(1); }
      process.stdout.write(next.join("."));
    ' "$current" "$bump")

    branch="chore/release-$next"
    if git rev-parse -q --verify "refs/tags/v$next" >/dev/null; then echo "release: v$next already exists" >&2; exit 1; fi
    if git ls-remote --exit-code -q --heads origin "$branch" >/dev/null; then echo "release: origin already has $branch" >&2; exit 1; fi

    root=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")
    wt="$root/.worktrees/${branch//\//-}"
    log=$(mktemp)
    git worktree add -q -b "$branch" "$wt" origin/main
    cleanup() { cd "$root"; git worktree remove --force "$wt"; git branch -q -D "$branch"; rm -f "$log"; }
    trap cleanup EXIT
    cd "$wt"

    for f in package.json .claude-plugin/plugin.json; do
      node -e '
        const fs = require("fs");
        const [file, cur, next] = process.argv.slice(1);
        const text = fs.readFileSync(file, "utf8");
        const from = `"version": "${cur}"`;
        if (text.split(from).length !== 2) { console.error(`release: ${file} does not name ${cur} exactly once`); process.exit(1); }
        fs.writeFileSync(file, text.replace(from, `"version": "${next}"`));
      ' "$f" "$current" "$next"
    done

    echo "release: $current -> $next ($bump), running npm test" >&2
    if ! npm test >"$log" 2>&1; then tail -40 "$log" >&2; echo "release: npm test failed; nothing pushed" >&2; exit 1; fi
    summary=$(awk '/^(#|ℹ) (tests|pass|fail) [0-9]+$/ { printf "%s%s %s", (n++ ? ", " : ""), $3, $2 }' "$log")

    git commit -q -am "chore: release $next"
    git push -q origin "$branch"
    merged=$(sed -E 's/^(.*) \(#([0-9]+)\)$/#\2 \1/; s/^/- /' <<<"$subjects")
    printf 'Merged since %s:\n\n%s\n\nThe marketplace serves the version in plugin.json, so installs stay on %s until this merges.\n\nnpm test — %s\n\nAfter it merges: `just release-tag`.\n' \
      "$last" "$merged" "$current" "$summary" \
      | gh pr create --base main --head "$branch" --title "chore: release $next" --body-file -

# Squash-merge the one open chore/release-* PR into main, confirm it merged, and delete its branch from origin
release-merge-pr:
    #!/usr/bin/env bash
    set -euo pipefail
    found=$(gh pr list --state open --base main --author @me --json number,headRefName | node -e '
      const prs = JSON.parse(require("fs").readFileSync(0, "utf8")).filter((p) => p.headRefName.startsWith("chore/release-"));
      if (prs.length === 0) { console.error("release-merge-pr: no open release PR"); process.exit(1); }
      if (prs.length > 1) { console.error(`release-merge-pr: more than one open release PR: ${prs.map((p) => `#${p.number}`).join(", ")}`); process.exit(1); }
      process.stdout.write(`${prs[0].number} ${prs[0].headRefName}`);
    ')
    read -r pr branch <<<"$found"
    gh pr merge "$pr" --squash
    state=$(gh pr view "$pr" --json state | node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0, "utf8")).state)')
    if [ "$state" != MERGED ]; then echo "release-merge-pr: #$pr is $state, not merged" >&2; exit 1; fi
    if git ls-remote --exit-code -q --heads origin "$branch" >/dev/null; then git push -q origin --delete "$branch"; fi
    echo "release-merge-pr: merged #$pr ($branch)"

# Tag the merged release: an annotated v<version> on the origin/main commit that set package.json's version, pushed to origin
release-tag:
    #!/usr/bin/env bash
    set -euo pipefail
    git fetch -q --tags origin
    version=$(git show origin/main:package.json | node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0, "utf8")).version)')
    tag="v$version"
    if git rev-parse -q --verify "refs/tags/$tag" >/dev/null; then echo "release-tag: $tag already exists" >&2; exit 1; fi
    sha=$(git log -1 --format=%H -S"\"version\": \"$version\"" origin/main -- package.json)
    git tag -a "$tag" -m "waybill $version" "$sha"
    git push -q origin "$tag"
    echo "release-tag: $tag -> $(git log -1 --format='%h %s' "$sha")"
