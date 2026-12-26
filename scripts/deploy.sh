#!/usr/bin/env bash
# Publishes the site: builds it here, as GitHub can't build Rattle, and pushes dist/ to the gh-pages branch.
set -euo pipefail
cd "$(dirname "$0")/.."
npm run build
echo ygg-flow.mikeobrien.io > dist/CNAME
touch dist/.nojekyll
# An index of its own, so that what is staged here stays as it is.
GIT_INDEX_FILE=$(mktemp -u)
export GIT_INDEX_FILE
git --work-tree=dist add -A -f .
tree=$(git write-tree)
rm -f "$GIT_INDEX_FILE"
parent=$(git ls-remote origin refs/heads/gh-pages | cut -f1)
[ -z "$parent" ] || git fetch -q origin gh-pages
commit=$(git commit-tree "$tree" ${parent:+-p "$parent"} -m "Site from $(git rev-parse --short HEAD)")
git push origin "$commit:refs/heads/gh-pages"
