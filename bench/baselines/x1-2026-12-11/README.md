# X1 freeze (2026-12-11)

Preserved results of the first referential/concept-first experiments and the comparison test split.
Do not re-run into these directories; a new question gets a new run directory.

- `SHA256SUMS`: every file of `bench/runs/X1-referential-concept`, `judge1`, `blind-round2` and the
  12 ladder runs `L-*` (paths relative to `bench/runs`). Check: `cd bench/runs && sha256sum -c ../baselines/x1-2026-12-11/SHA256SUMS`.
- `ARCHIVE.sha256`: tarball of the same files in `data/baselines/x1-2026-12-11-runs.tar.gz` (gitignored: MCFlow text).
- `FIGURATIVE.SHA256SUMS`: the comparison set, its fixed dev/test split and the once-scored test result
  (paths relative to `bench/figurative`). The test split is spent: it is not used for iteration again.
- Provenance after the 2026-12-11 rebase: `bench/provenance/RECONCILED.json` (file-hash match to pushed commits).
- Preregistered gates: `docs/REFERENTIAL-SPEC.md` 9.4 (unchanged); results against them in 13.3.
