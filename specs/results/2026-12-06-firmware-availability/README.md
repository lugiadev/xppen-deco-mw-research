---
id: XPD-RES-2026-12-06-firmware-availability
kind: research
title: "IT850B firmware availability"
scope: [firmware-acquisition, documentation]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: "none"
evidence:
  - "static: specs/devices/XHW-01-deco-mw.md"
---

# IT850B firmware availability

Sources inspected 2026-12-06; documentation and metadata only. No binary obtained or executed,
no device contacted, and no vendor query submitted. These findings do not grant any action.

- **FACT, exact model listing:** [XP-Pen Deco MW downloads](https://www.xp-pen.com/download/deco-mw.html)
  lists host drivers, manuals and wireless pairing tools. The rendered product-specific entries reviewed
  do not identify an IT850B firmware image. A host driver or pairing tool is not demonstrated to be
  firmware or to contain an appropriate image. This is not proof no firmware exists elsewhere.
  The page's five download tabs were enumerated exhaustively (`mac`, `windows`, `linux`, `manuals`,
  `others`); `others` holds a pamphlet and two legacy host drivers and no updater. There is no
  firmware entry for product id `846` (Deco MW).
- **OWNER STATEMENT, public availability exhausted (2026-12-06):** the owner has personally made
  multiple attempts to locate the original IT850B stock firmware and found none. This is recorded as
  a **known research blocker**: no source identified so far publishes it. It does **not** establish
  that the image is universally unobtainable — only that public search has been unsuccessful. Future
  agents should not re-run conventional firmware-page searches without new concrete evidence.
- **FACT, official serial-gated distribution channel (protocol mapped):** XP-Pen does operate an
  official firmware lookup at [xp-pen.com/support/firmware.html](https://www.xp-pen.com/support/firmware.html).
  It is a serial-gated **distribution channel**, not a public download page, which is why page-level
  searches miss it. The protocol, read from the page's own inline script:
  - `POST /firmware/verify_number.html`, form field `product_number` = the device serial, response
    JSON `{ code, msg, ... }`. `code == -1` or `0` renders the message and shows no result;
    a success code reveals a `.firmware_info` block carrying a `roller-id`.
  - `GET /firmware/file.html?system=Windows|macOS&roller_id=<id>&product_number=<serial>&t=<epoch>`
    returns the upgrade package for that serial. Two buttons exist: `.down_windows`, `.down_mas`.
  - A successful lookup is therefore the only documented route from a serial number to an official
    IT850B-derived package, and it is **not** reachable by browsing.
  - **Not run.** Submitting a serial is a vendor call with a device identifier, which needs its own
    owner grant; `R2` also forbids an agent reading or committing a person-identifying serial. The
    owner can perform the lookup directly in a browser and hand over the resulting package as an
    `artifact-intake`.
- **FACT, applicability list:** [XP-Pen's Android connection FAQ](https://www.xp-pen.de/faq-0-231.html)
  lists Deco MW among applicable models and states a no-cursor symptom on some models may be resolved
  with an update tool obtained from technical support. It does not promise a package for IT850B or
  establish compatibility with XHW-01 or its revision.
- **FACT, generic distribution:** [XP-Pen's firmware upgrade guide](https://www.xp-pen.com/firmware-upgrade-guide.html)
  describes model-specific Windows and macOS upgrade packages, warns against other models and warns
  interruption may damage a device. This is neither an IT850B package nor an established recovery path.
- **FACT, lookup boundary — superseded by the protocol above:** The
  [vendor firmware lookup](https://www.xp-pen.com/support/firmware.html) asks for a product serial to
  check whether an update is needed. No serial was accessed or submitted. Its endpoints and response
  shape are now mapped (see above); whether a given serial yields an IT850B package remains unknown.
- **FACT, related repository:** [NiceAesth/xppen-dumps](https://github.com/NiceAesth/xppen-dumps)
  describes stock dumps and patched Intel HEX files, warning against cross-model/revision flashing.
  No IT850B-compatible file, original vendor provenance, or completeness was established from reviewed
  metadata; repository content is not automatically equivalent to a vendor distribution.

**NOT MEASURED:** XHW-01 firmware version, compatible image, integrity, packaging format, updater
behavior, image coverage and recovery route. A source-authenticated model/revision-specific package
and artifact-intake grant would be prerequisites for acquisition and offline inspection; acquisition
would not authorize execution, updater use, or device write. A vendor lookup or contact is a separate
owner decision and may require personal device identifiers that project rules forbid agents to read.

**Do not cross-apply images.** Nothing here establishes that a Deco M, another Deco MW revision, or
`xppen-dumps` content is compatible with `UG904_BPH0813B-A(AT32F415)1K`. The build string is the only
identity anchor and it must match, or a `device:` measurement must prove equivalence.

## What this does not grant

This dossier is evidence only and grants no artifact intake, device write, hardware modification, release or vendor contact.
