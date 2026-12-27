#!/usr/bin/env bash
# Every check at once. The browser ones need `npm run dev` in another terminal.
cd "$(dirname "$0")/.." || exit 1
run="node --experimental-strip-types --no-warnings"
logs=$(mktemp -d)
npm run -s check:engine || exit 1
declare -A jobs
npx tsc --noEmit > "$logs/types" 2>&1 & jobs[types]=$!
npm run -s lint > "$logs/lint" 2>&1 & jobs[lint]=$!
$run --test test/*.test.ts > "$logs/unit" 2>&1 & jobs[unit]=$!
timeout 80 $run test/browser.ts > "$logs/nodes" 2>&1 & jobs[nodes]=$!
timeout 80 $run test/points.ts > "$logs/points" 2>&1 & jobs[points]=$!
timeout 80 $run test/hdr.ts > "$logs/hdr" 2>&1 & jobs[hdr]=$!
timeout 80 $run test/yggf.ts > "$logs/look" 2>&1 & jobs[look]=$!
timeout 80 $run test/milk.ts > "$logs/milk" 2>&1 & jobs[milk]=$!
# The editor's checks are in parts, each with a browser of its own.
for part in 1 2 3 4 5; do PART=$part timeout 80 $run test/ui.ts > "$logs/ui$part" 2>&1 & jobs[ui$part]=$!; done
code=0
for name in types lint unit nodes points hdr look milk ui1 ui2 ui3 ui4 ui5; do
  wait "${jobs[$name]}"; ended=$?
  if [ $name = unit ]; then grep -E "^(not ok|# (pass|fail))|Error" "$logs/unit"; else cat "$logs/$name"; fi
  [ $ended = 0 ] || { code=1; echo "FAIL $name$([ $ended = 124 ] && echo ': it took too long')"; }
done
exit $code
