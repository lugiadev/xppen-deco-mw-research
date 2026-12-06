# artifacts/ — the binary layer

Two spaces that never touch:

| Path | Committed | What it is |
| --- | --- | --- |
| `manifests/` | yes | one `XA-<sha12>.md` per binary: hash, size, source, acquisition method, device, version |
| `blobs/` | **no** | the bytes themselves, ignored by git |
| `captures/` | **no** | raw capture logs and traces, ignored by git |
| `INDEX.md` | generated | the registry, rewritten by `bun run specs` |

## Why the split

A firmware image is rarely redistributable and always large. A manifest is neither. Committing the
manifest and ignoring the blob gives a repository that a future session can audit — it knows exactly
which bytes were studied — without carrying binaries it has no right to carry.

## The rules

1. **Identity is the hash.** `id` must equal `XA-` plus the first twelve hex characters of
   `sha256`. Two files that differ by one byte are two artifacts.
2. **One manifest per blob.** A blob path is claimed by exactly one manifest. An unregistered blob
   is a checker error: that is how a stray dump silently becomes "the firmware" three sessions later.
3. **A blob is never edited.** A patched image is a new file with a new hash and a manifest whose
   `derivedFrom:` names its parent.
4. **A missing blob is legal.** `absent: true` says "the manifest is here, the bytes are elsewhere".
   Every acquisition step is recorded in `provenance:` anyway, so anybody can re-acquire and verify
   the hash.
5. **The checker re-hashes what it can see.** If a blob is present and its hash or size differs from
   the manifest, that is an error, not a warning — a wrong binary that looks registered is worse
   than no registration at all.

## Adding an artifact

```text
cp specs/templates/ARTIFACT.md artifacts/manifests/XA-<sha12>.md
```

Fill the hash from `sha256sum` (or `bun -e '...'`), the size in bytes, the source, the exact method,
and the device record id. Then `bun run check`; if the blob is absent it stays a warning, if the
hash is wrong it is an error.

## What an artifact does not prove

A manifest proves what a file *is*. It proves nothing about whether that file belongs on this
hardware revision. That is the device record's job, and the two are joined by `device:`.
