#!/usr/bin/env bash
# Every check at once. The two browser ones need `npm run dev` in another terminal.
cd "$(dirname "$0")/.." || exit 1
run="node --experimental-strip-types --no-warnings"
logs=$(mktemp -d)
npm run -s generate
npx tsc --noEmit > "$logs/types" 2>&1 & types=$!
$run --test test/*.test.ts > "$logs/unit" 2>&1 & unit=$!
timeout 80 $run test/browser.ts > "$logs/nodes" 2>&1 & nodes=$!
timeout 80 $run test/ui.ts > "$logs/ui" 2>&1 & ui=$!
code=0
wait $types || code=1
wait $unit || code=1
wait $nodes || code=1
wait $ui || code=1
cat "$logs/types"
grep -E "^(not ok|# (pass|fail))|Error" "$logs/unit"
cat "$logs/nodes" "$logs/ui"
exit $code
