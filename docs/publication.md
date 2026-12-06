# Publication, Privacy, and Firmware Redistribution Notes

This document records the publication boundary, privacy/history audit, licensing options, and
required safety disclosures for `xppen-deco-mw-patcher`.

---

## 1. What is published vs. deliberately excluded

### Published in Git

- Source code and offline tests under `scripts/`, `apps/louise/`, and `.claude/hooks/`
- Specifications, decisions, hypotheses, benches, and research dossiers under `specs/`
- Artifact metadata and cryptographic manifests under `artifacts/manifests/` (`XA-<sha12>`) and
  `artifacts/builds/*.manifest.json`
- Passive captures and transaction journals under `artifacts/captures/` (serial strings redacted)
- Public documentation under `docs/`, `CONTRIBUTING.md`, and `README.md`

### Excluded from Git and publication

| Excluded Item | Enforcement | Reason |
|---|---|---|
| **Stock firmware binaries** (`artifacts/blobs/`, `artifacts/stock/mirrors/`) | `.gitignore` | Third-party binary IP. Redistribution rights are **not established**. Only the SHA-256 hash and analysis findings are published |
| **Built full-flash `.bin` images** (`artifacts/builds/*.bin`) | `.gitignore` | Contain 128 KiB stock vendor firmware bytes overlaid with patch caves; excluded for third-party IP |
| **Vendor updater executable** (`.scratch/toolIntake/xppen-tools.exe`) | `.gitignore` | Proprietary third-party executable |
| **Session scratch & local state** (`.scratch/`, `.claude/state/`, `.claude/settings.local.json`) | `.gitignore` | Working notes, local listings, and session state |
| **Device serial strings** | Manual redaction (Rule R2) | Person/unit-identifying hardware serial (`iSerialNumber=3`) redacted across manifests, captures, and `specs/devices/XHW-01-deco-mw.md` |
| **Credentials, secrets, and account identifiers** | Rule R2 + audit | Never committed; owner off-machine backup accounts are never named |

### Why `scripts/patches/emitter/emitter.bin` is tracked while `artifacts/builds/*.bin` are excluded

`git ls-files '*.bin'` returns exactly one file: `scripts/patches/emitter/emitter.bin`.

- **`scripts/patches/emitter/emitter.bin`** (300 bytes, SHA-256
  `a000546263b9c184838d120eb429e5ef0a64d7f0f4d73213835d415b33e1da6d`, committed in `3456593`) is
  a standalone Thumb-2 code cave assembled from `scripts/patches/emitter/emitter.s` by Keystone. It
  contains **zero stock vendor firmware bytes** and functions as a build/test fixture alongside
  `scripts/patches/emitter/emitterBytes.ts`.
- **`artifacts/builds/*.bin`** (for example `rc-e8443d821d31.bin` and `rc-3924e81e52f6.bin`, each
  131,072 bytes) are complete 128 KiB flash images built by patching a local copy of the stock
  firmware. Because they redistribute stock vendor bytes, they are gitignored and replaced in Git by
  their `.manifest.json` metadata and `scripts/build/build.ts` patch definitions.

---

## 2. Firmware identity (hash published, bytes excluded)

```text
File:     ic902-main-f6e8eb565043.bin
Size:     131072 bytes (128 KiB)
Base:     0x08000000
SHA-256:  f6e8eb5650433c5fb9589d985b1989c0181dbd65c37b0250d865e3aaaaf4c850
```

A researcher with physical access to an identical unit can dump their own stock image and verify
reproducibility against this SHA-256 hash.

---

## 3. Verified privacy and Git history audit

Audit performed across the working tree, all **47 commits** on `refs/heads/master` (`54d26fe`..`a03d448`),
and all **261 refs** in `.git` (including 260 local `refs/t3/orchestration-v2/checkpoints/*` refs).

| Audit Check | Scope | Result |
|---|---|---|
| `.env*`, `*.pem`, `*.key`, `*.rar`, `*.zip` in working tree & Git objects | `git ls-files`, `git rev-list --objects --all`, `git log --all --diff-filter=A` | **Clean.** None present in any tracked file or historical commit object |
| Credentials, API keys, bearer tokens | All tracked files & `artifacts/captures/*.{json,log}` | **Clean.** Every match for `token` or `secret` is a technical term (USB `IN token`, confirmation/capability tokens, LZ tokens, or `AGENTS.md` R2 policy text) |
| Stock firmware / vendor `.exe` in Git history | `git rev-list --objects --all` | **Clean.** Only `artifacts/blobs/.gitkeep`, `artifacts/blobs/README.md`, and the 300 B `scripts/patches/emitter/emitter.bin` fixture exist |
| Device serial redaction | `specs/devices/XHW-01-deco-mw.md`, `artifacts/manifests/`, `artifacts/captures/` | **Clean.** Serial string redacted (`serial=<redacted>`, `"serialRedacted": true`) |
| Google Drive / off-machine backup references | All tracked files | **No account identifiers.** `XD-08`, `accept-xd08-rc-deployment.md`, and `2026-12-09-incident-report/README.md` mention `artifacts.rar` / Google Drive generically without any account ID, email, or URL |
| **Machine-local path in config** | Working tree & Git history | **Cleaned in working tree; remains in `54d26fe` history:** `.claude/settings.json:23-24` previously held two machine-local user-home deny paths (removed in closure commit; see §4) |
| **Commit author metadata** | All 47 `master` commits | **PRESENT in 1 commit:** Commit `e37d0d7` (`feat(recovery): harden offline IT850B recovery transactions`) carries local user/email author metadata, whereas the other 46 commits use `ollie <ollie@localhost>` |
| Local orchestration checkpoint refs | `git show-ref` | 260 `refs/t3/orchestration-v2/checkpoints/*` refs exist locally in `.git`. They contain no binaries or `.env` files, and pushing `master` only (`git push origin master`) excludes them |
| Active `device-write` governance grants | `specs/decisions/XD-08*.md`, `XD-09*.md` | **Closed during Project Closure:** `XD-08` moved to `superseded` by `XD-09`, and `XD-09` withdrew `grants: []`; `DeviceWriteGrant.fromRepository()` now throws `MissingGrantError` |
| Remote configured | `git remote -v` | **None configured** |

---

## 4. Remediation options for local username/email metadata (owner decision)

No history rewrite has been executed. Because `.claude/settings.json:23-24` (`54d26fe`) and commit
`e37d0d7` author metadata are already in Git history, deleting lines from the working tree alone
does not remove them from past commits. Three options exist:

| Option | Action | Cost / Trade-off |
|---|---|---|
| **Option A — Forward cleanup + push `master` only (recommended if historical metadata in `54d26fe`/`e37d0d7` is acceptable)** | Remove the two machine-local paths from `.claude/settings.json` in the closure commit (done), close `XD-08`/`XD-09` grants (done), and push `refs/heads/master` only | Preserves all 47 commit hashes cited across `specs/` (`4a9c482`, `643b543`, `7dcaae3`, `a03d448`), while `54d26fe` and `e37d0d7` retain the local username/author metadata in history |
| **Option B — Rewrite history (`git filter-repo`)** | Scrub `.claude/settings.json:23-24` from `54d26fe..HEAD` and rewrite `e37d0d7` author/committer metadata to `ollie <ollie@localhost>` | Completely removes the local username and email from Git history, **but invalidates cited commit hashes** across `specs/` and `docs/` |
| **Option C — Clean single-commit public export** | Copy the sanitised working tree into a fresh repository with one initial commit | Completely clean history, **but loses the 47-commit research and incident timeline**, which is itself a core research artifact |

---

## 5. Licensing options and third-party intellectual property

**No `LICENSE` file exists yet.** Selecting a licence is an owner decision. Recommended options:

- **Source code (`scripts/`, `apps/louise/`, `.claude/hooks/`):** **MIT** or **Apache-2.0**
- **Documentation & specifications (`docs/`, `specs/`, `README.md`):** **CC-BY-4.0**
- **Explicit firmware & vendor-tool exclusion:** Add a clear notice in `LICENSE` and `README.md` that
  third-party stock firmware images, derived 128 KiB patched binaries, and vendor tools remain the
  property of their respective rights holders and are **excluded** from the project's open-source
  licence.

### Third-party IP status

| Item | Status |
|---|---|
| XP-Pen Deco MW stock firmware (`f6e8eb565043…`) | Third-party IP; bytes not redistributed; SHA-256 and analysis findings only |
| `xppen-tools.exe` | Proprietary vendor software; not tracked; static-analysis findings only |
| Artery AT32F415 manual, USB 2.0 & Arm docs | Cited by reference/URL only |
| Community references (`OpenTabletDriver`, `gaomon-s620-cfw`, `xppen-tools-builds`, `ic901_firmware_tool`) | Cited in `specs/references/externalLessons.md`; no firmware blobs vendored |
| `keystone` / `capstone` | External Python dependencies (BSD/permissive); not vendored |

---

## 6. Retired and unsafe artifacts

These artifacts are preserved as historical research evidence and must remain clearly labelled:

| Artifact | Required Label |
|---|---|
| `artifacts/builds/rc-*.bin` (e.g. `rc-e8443d821d31.bin`) | **RETIRED AND UNSAFE.** Contains a fatal USB interrupt pointer-dereference defect (`0x0800F634`) and stack-balance defects. Never flash. |
| `scripts/patches/rc/**` | **RETIRED.** Source code of the defective RC build; preserved for postmortem study only. |
| `apps/louise/` | Complete and unit-tested offline, **never validated against working RC hardware.** |
| Observed DFU recovery (`23:45:38`, K8 / PA15 / blank store) | **Research finding, not a supported recovery procedure.** |

### Required safety statement

Any public summary or release page for this repository must include an equivalent disclosure:

> **Safety.** The Performance RC in this repository is retired and unsafe. It contains a USB
> interrupt defect that renders the tablet non-functional. Do not flash it. The recovery described
> here was observed once, on one unit, under conditions that were not instrumented. It is a research
> finding, not a supported procedure.

---

## 7. Pre-publication checklist

- [x] `git ls-files` contains no stock firmware bytes, built full-flash `.bin`, or vendor `.exe`
- [x] `git rev-list --objects --all` and `git log --all --diff-filter=A` audited across all 47 `master` commits and 260 `t3` checkpoint refs — zero binaries/secrets/`.env`
- [x] Device serial strings redacted across manifests, captures, and `specs/devices/XHW-01-deco-mw.md`
- [x] `bun run check` passes (`0 error(s), 0 warning(s)`)
- [x] `bun run scripts/acq/verifyStock.ts` passes (`archive intact — 0 findings`)
- [x] `py scripts/verify/capstone_verify.py` on `rc-e8443d821d31.bin` passes (`270 checks, 0 failed`; `--self-test` 10/10 caught)
- [x] Machine-local user-home paths removed from `.claude/settings.json` in working tree (owner to confirm Option A vs B/C for historical `54d26fe` / `e37d0d7`)
- [x] `XD-08` and `XD-09` `device-write` grants closed (`superseded` / `grants: []`) and `scripts/bootloader/liveTransport.test.ts` updated
- [ ] **Owner:** Review `docs/personalities.md` (especially Nyx section) for intended public scope
- [ ] **Owner:** Choose and commit `LICENSE` (plus firmware exclusion note)
- [ ] **Owner:** Confirm target public GitHub remote URL and visibility, and push `master` only (excluding `refs/t3/*`)
