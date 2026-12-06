# Contributing to this Archive

This repository is a **closed engineering research archive**, not an actively maintained product or
custom-firmware distribution. The physical experiment has concluded, the Performance RC is retired,
and the test tablet (`XHW-01`) has been restored to stock firmware.

---

## What is welcome

- **Documentation accuracy improvements:** fixing typos, clarifying citations, repairing broken
  links, or tightening cross-references to primary specifications, addresses, captures, or commits.
- **Reproducibility & offline analysis fixes:** corrections to static-analysis tools, offline
  benchmarks, or specification checks that improve fidelity to primary evidence.

## What will be declined

- **Firmware deployment or flashing instructions/tooling** targeting physical tablets.
- **Pull requests recommending or enabling the retired Performance RC** (`rc-e8443d821d31` or
  derivatives), or presenting the observed K8/PA15 recovery as a reliable or supported procedure.
- **Misrepresenting modelled results as hardware measurements** (see `AGENTS.md` R10: *1000 HID
  reports/s is not 1000 independent position samples/s*). Every quantitative rate or error claim
  must name its instrument, measurement window, and source artifact, or be explicitly labelled
  `Modelled` / `Offline`.
- **Adding third-party binaries, stock firmware bytes, vendor executables, secrets, device serials,
  or machine-local paths/account identifiers.**

---

## Repository workflow & checks

This repository uses **Bun** (`bun` / `bunx` only; never `npm`, `npx`, `pnpm`, or `yarn`) and
**Python** (`py`) with Keystone/Capstone for assembly verification.

Before submitting any change to documentation, specs, or scripts:

1. **Specification & governance check:**
   ```sh
   bun run check
   ```
   If generated index views (`specs/NOW.md`, `specs/INDEX.md`, `artifacts/INDEX.md`) need updating:
   ```sh
   bun run specs
   ```
2. **Test suite:**
   ```sh
   bun run test
   ```
   Or full repository suite:
   ```sh
   bun test --timeout 15000
   ```
3. **Capstone verification self-test** (if modifying disassembly/verification scripts):
   ```sh
   py scripts/verify/capstone_verify.py --self-test <built.bin> <stock.bin>
   ```
4. **Archive integrity check** (if you hold local verified stock dumps):
   ```sh
   bun run scripts/acq/verifyStock.ts
   ```

### Naming & repository rules

- TypeScript filenames use `camelCase`; record files use `<ID>-<slug>.md`; artifact manifests use
  `XA-<sha12>-<slug>.md`.
- `artifacts/blobs/` and `artifacts/captures/` are immutable/write-once: never overwrite an existing
  capture or blob; new artifacts receive a new `XA-<sha12>` manifest.
- Do not cite gitignored `.scratch/` paths or line numbers in public documentation; cite firmware
  addresses, commit hashes, or tracked `specs/` / `artifacts/manifests/` files instead.
- Do not run automated tests or scripts against physical tablet hardware.

---

## Third-party IP & licensing boundary

- **Stock firmware (`f6e8eb565043…`) and vendor tools (`xppen-tools.exe`) remain third-party
  property.** Do not submit firmware dumps, `.bin` full-flash builds, vendor executables, or bulk
  disassembly listings.
- Only SHA-256 hashes, addresses, and fair-analysis findings belong in this repository. See
  [`docs/publication.md`](docs/publication.md) for licensing and privacy details.
