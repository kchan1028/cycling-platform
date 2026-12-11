# Agent instructions

## Shipping changes

When a change is finished, use the `agent-pipeline` skill. Do not open PRs or merge by hand.
Tell it which agent you are (`claude`, `codex` or `grok`).

CI (`.github/workflows/ci.yml`) runs the backend tests, the frontend typecheck and unit tests, and Playwright
on every PR. This private repo is on GitHub's free plan, which has no branch protection, so no check can be
required: the pipeline opens the PR and a person merges it once CI is green.

Settings for this repo (read by the pipeline script; delete any line to use the default):

```agent-pipeline
base: main
package_manager: npm
test_dir: tests
max_review_loops: 3
local_tests: true
record_roles: false
# No required check is possible on this plan, so GitHub would merge at once: leave the merge to a person.
auto_merge: false
wait_for_merge: false
checks: typecheck,lint,unit
sensitive: **/auth/** **/migrations/** package.json package-lock.json .github/** **/.env*
docs_only: *.md docs/** **/*.md
```
