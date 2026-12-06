# specs/decisions/instruments/ — acceptance instruments

Owner-authored acceptance files. No agent writes this folder; the guard denies it and the checker
verifies that a quote attributed to an instrument actually appears in the file.

## Why

A decision only becomes `active` when an acceptance block carries the owner's own words. Two routes:

- `{by: owner, date, quote, session, at}` — verified against the local Claude Code transcript. The
  quote must be a whole owner message if it is under 20 characters; "yes" alone is evidence of
  nothing and "go" is a substring of "do not go ahead".
- `{by: owner, date, quote, instrument: specs/decisions/instruments/<file>.md}` — verified against
  this folder. Use it when the owner is not in a Claude Code session, for example from the app or
  from a written note.

## Shape of an instrument

```text
# Acceptance — XD-02

I grant device-write for XHW-01 firmware backup only. No flashing.

— owner, 2026-12-07
```

The quoted text in the decision must appear in this file verbatim, modulo whitespace.
