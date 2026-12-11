#!/usr/bin/env bash
# Download the freely licensed referential/metaphor data used by bench/referential/run.js into
# data/referential/ (gitignored). Licenses were read at the source on 2026-12-10; see
# docs/REFERENTIAL-SPEC.md section 4 before any use beyond research benchmarking.
#   LCC Metaphor Datasets (small)  CC BY-NC-SA 4.0       https://github.com/lcc-api/metaphor
#   Tsvetkov et al. 2014 resources ODbL 1.0              https://github.com/ytsvetko/metaphor
#   Mohammad et al. 2016 (MOH)     NRC: free for research http://saifmohammad.com/WebPages/metaphor.html
# Nothing here is needed at runtime: lyrics/referential.js never reads files.
set -euo pipefail
D="${1:-$(cd "$(dirname "$0")/../.." && pwd)/data/referential}"
mkdir -p "$D/lcc/small" "$D/tsvetkov2014/supersenses" "$D/moh2016"

T=https://raw.githubusercontent.com/ytsvetko/metaphor/master
for f in an_mets.txt an_nonmets.txt svo_mets.txt svo_nonmets.txt README; do curl -fsSL -o "$D/tsvetkov2014/$f" "$T/input/$f"; done
curl -fsSL -o "$D/tsvetkov2014/LICENSE.md" "$T/LICENSE.md"
curl -fsSL -o "$D/tsvetkov2014/abstractness.predictions" "$T/resources/abstractness/en/abstractness.predictions"
curl -fsSL -o "$D/tsvetkov2014/abstractness.README" "$T/resources/abstractness/README"
for p in noun verb adj; do curl -fsSL -o "$D/tsvetkov2014/supersenses/wn_$p.supersenses" "$T/resources/supersenses/wn_$p.supersneses"; done

L=https://raw.githubusercontent.com/lcc-api/metaphor/main
curl -fsSL -o "$D/lcc/LICENSE" "$L/LICENSE"
curl -fsSL -o "$D/lcc/README.md" "$L/README.md"
curl -fsSL "$L/LCC_Metaphor_Dataset.small.tar.gz" | tar xz -C "$D/lcc/small"

curl -fsSL -o "$D/moh2016/Metaphor-Emotion-Data-Files.zip" http://saifmohammad.com/WebDocs/Metaphor-Emotion-Data-Files.zip
(cd "$D/moh2016" && unzip -o -q Metaphor-Emotion-Data-Files.zip -x "__MACOSX/*")

# Expected sizes on 2026-12-10 (a check, not a guarantee): en_small.xml 16723717 bytes, 16265 LmInstance;
# MOH Data-metaphoric-or-literal.txt 1640 data lines (410 metaphorical, 1229 literal); an/svo test sets 100/100 and 111/111.
grep -c "<LmInstance " "$D/lcc/small/en_small.xml"
wc -l "$D/tsvetkov2014/"*_mets.txt "$D/tsvetkov2014/"*_nonmets.txt
