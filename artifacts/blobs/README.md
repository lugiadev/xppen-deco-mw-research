# artifacts/blobs/ — uncommitted bytes

Ignored by git. Nothing here has a name that means anything; identity lives in
`artifacts/manifests/`. A blob in this folder without a manifest is a checker error.

Suggested layout, by vendor and model, so a human can find things before the hash registry does:

```text
blobs/xppen/deco-mw/<fwversion>-<sha12>.bin
<captures live in artifacts/captures/, not here>
```

A path is a convenience. The hash is the truth.
