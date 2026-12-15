# Agent instructions

## Codebase map (read before exploring)

- Before exploring or changing code, read [docs/codebase/INDEX.md](docs/codebase/INDEX.md), then only the pages and files it points to. Use the `codebase-map` skill.
- Check freshness first: `~/.agents/skills/codebase-map/scripts/map-status.sh`. If it reports stale files in your area, update those entries (`codebase-map` update mode) before trusting them.
- If the map lacks the answer, search the code, then add what you found to the map in the same change.
- When a change adds, moves, renames or deletes something the map names, fix the map in the same change and run `~/.agents/skills/codebase-map/scripts/lint.sh`.
- The code wins over the map. Never put secrets or real personal data in it.

## Shipping changes

When a change is finished, use the `agent-pipeline` skill. Do not open PRs or merge by hand.
Tell it which agent you are (`claude`, `codex` or `grok`).

CI (`.github/workflows/ci.yml`) runs the backend tests, the frontend typecheck and unit tests, and Playwright
on every PR. This private repo is on GitHub's free plan, which has no branch protection, so no check can be
required. The owner chose automatic merging anyway: the pipeline's local review and Playwright run gate the
merge, and CI runs on the PR and on main afterwards, so a red CI run means a follow-up fix.

Settings for this repo (read by the pipeline script; delete any line to use the default):

```agent-pipeline
base: main
package_manager: npm
test_dir: tests
max_review_loops: 3
local_tests: true
record_roles: false
# No required check is possible on this plan, so this merges as soon as the PR opens (owner's choice).
auto_merge: true
wait_for_merge: false
checks: typecheck,lint,unit
sensitive: **/auth/** **/migrations/** package.json package-lock.json .github/** **/.env*
docs_only: *.md docs/** **/*.md
```
