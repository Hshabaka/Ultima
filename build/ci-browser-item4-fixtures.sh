#!/usr/bin/env bash
# Stage exact historical sources on the disposable runner, without network requests.
set -euo pipefail
FIXTURES=${1:?Pass a disposable fixture path}
mkdir -p "$FIXTURES/predecessor"
git show 7adc5213c09eb7c979d0e87545771382ce96f43b:js/graph.js > "$FIXTURES/old-graph.js"
git show fa0b212a927ed8c02133de8d3a5fbb54d37c7ab6:js/tagpage.js > "$FIXTURES/old-tagpage.js"
git show ce4951f932c392e7b454f0e5fd062e099aa8e222:js/backup.js > "$FIXTURES/old-backup.js"
git show aac57e4adf7d814987b19bb003eaae2c2528bfa0:js/zip.js > "$FIXTURES/old-zip.js"
git show 773bb5295efeef0c275479c275e3b5e75e2a38d5:js/cloud-ui.js > "$FIXTURES/old-cloud-ui.js"
git archive 3e306dfdaea976c49bbad06573b1c045ac79b9fe | tar xf - -C "$FIXTURES/predecessor"
python3 build/pages-artifact.py --out "$FIXTURES/candidate"
# Raw journal modules are test fixtures, not entries in the shipped artifact.
mkdir -p "$FIXTURES/journal" "$FIXTURES/shell-prior-source"
cp js/{store,generation-codec,generation-retirement-journal,generation-weekly}.js "$FIXTURES/journal/"
# #450 touches only the registry docs; pin its unchanged released shell for pixel parity.
git archive 968b96caef18b21c4a25593c4fcd662131897780 | tar xf - -C "$FIXTURES/shell-prior-source"
python3 "$FIXTURES/shell-prior-source/build/pages-artifact.py" --out "$FIXTURES/shell-prior"
