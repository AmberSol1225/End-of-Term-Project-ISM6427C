#!/usr/bin/env bash
# Re-runs every runnable knowledge example from the repository root. All offline:
# TheMealDB, Claude and GitHub are fixtures or fakes. Nothing is sent anywhere.
# Needs Node 22 and Python 3. Browser checks need Playwright's Chromium; the QA suite
# needs @playwright/test and @axe-core/playwright (set QA_NODE_MODULES to a folder
# that has them, or the QA suite is skipped and reported as SKIPPED).
# supabase-auth-engineer/examples installs `jose` into its own gitignored node_modules
# (npm registry needed once). Its Postgres example needs the Postgres server binaries
# (PG_BIN, or /usr/lib/postgresql/*/bin) and is reported as SKIPPED without them (exit 77).
set -u
cd "$(dirname "$0")"
pass=0; fail=0; skipped=0
run() {
  local dir=$1; shift; local rc=0
  (cd "$dir" && "$@" >/tmp/knowledge-run.log 2>&1) || rc=$?
  if [ "$rc" -eq 0 ]; then echo "ok    $dir: $*"; pass=$((pass+1))
  elif [ "$rc" -eq 77 ]; then echo "SKIPPED $dir: $*"; tail -1 /tmp/knowledge-run.log; skipped=$((skipped+1))
  else echo "FAIL  $dir: $*"; tail -5 /tmp/knowledge-run.log; fail=$((fail+1)); fi
}

# One example folder has its own dependency (jose), installed locally and gitignored.
if [ ! -d supabase-auth-engineer/examples/node_modules/jose ]; then
  (cd supabase-auth-engineer/examples && npm ci --no-audit --no-fund --silent >/tmp/knowledge-npm.log 2>&1) || { echo "WARN  npm ci failed for supabase-auth-engineer/examples (see /tmp/knowledge-npm.log)"; }
fi

run mealdb-api-expert/examples node 01-recipe-finder.mjs
run mealdb-api-expert/examples node 02-whats-in-my-fridge.mjs
run mealdb-api-expert/examples node 03-meal-planner.mjs
run mobile-pwa-expert/examples node 01-manifest-check.mjs
run mobile-pwa-expert/examples node 02-offline-and-install-ui.mjs
run agent-console-engineer/examples node 01-sse-relay.mjs
run agent-console-engineer/examples node 02-tool-loop.mjs
run agent-console-engineer/examples node 03-github-atomic-commit.mjs
run security-expert/examples node 01-password-hash.mjs
run security-expert/examples node 02-session-and-csrf.mjs
run security-expert/examples node 03-path-policy-and-secret-scan.mjs
run netlify-engineer/examples node 01-function-handler.mjs
run netlify-engineer/examples python3 -I 02-netlify-toml-check.py netlify.toml.example
run netlify-engineer/examples node 03-blobs-conditional-writes.mjs
run ui-designer-apple-liquid-glass/examples node 01-contrast-check.mjs
run ui-designer-apple-liquid-glass/examples node 02-glass-fallbacks.mjs
run ux-designer-apple-hig/examples node 01-copy-and-states-lint.mjs
run ux-designer-apple-hig/examples node 02-approve-dialog-check.mjs
run frontend-engineer/examples node 01-sse-client.mjs
run frontend-engineer/examples node 02-chat-page-check.mjs
run restaurant-data-curator/examples node 01-validate-check.mjs
run restaurant-data-curator/examples node 02-cuisine-to-area.mjs
run restaurant-data-curator/examples node 03-jsonld-from-entry.mjs
run software-architect/examples node 01-contract-drift-check.mjs
run software-architect/examples node 02-adr-lint.mjs
run orchestrator/examples node 01-plan-check.mjs
run orchestrator/examples node 02-handoff-router.mjs
run meta-agent/examples node 01-lint-agents-and-skills.mjs
run meta-agent/examples node 02-eval-runner.mjs
run supabase-auth-engineer/examples node 01-verify-access-token.mjs
run supabase-auth-engineer/examples node 02-role-gate.mjs
run supabase-auth-engineer/examples node 03-profiles-rls.mjs

if [ -n "${QA_NODE_MODULES:-}" ] && [ -d "$QA_NODE_MODULES/@playwright/test" ]; then
  ln -sfn "$QA_NODE_MODULES" qa-engineer/examples/node_modules
  run qa-engineer/examples npx playwright test --trace off
  rm -f qa-engineer/examples/node_modules; rm -rf qa-engineer/examples/test-results qa-engineer/examples/playwright-report
else
  echo "SKIPPED qa-engineer/examples (set QA_NODE_MODULES; see qa-engineer/examples/README.md)"; skipped=$((skipped+1))
fi
echo "passed $pass, failed $fail, skipped $skipped"
[ "$fail" -eq 0 ]
