# <title> — tasks

| ID | Task | Status | Depends | Gate | Owner paths | Required | Verification | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| T1 | <task> | pending | — | — | <globs> | static | unverified | — |

Status: `pending`, `in_progress`, `blocked`, `done`, `cancelled`. Ladder:
`unverified < static < offline < device-run < owner-seen`. Evidence entries are classed (`auto:`,
`static:`, `offline:`, `device:`, `owner:`, `provisional:`) and separated by `;`. A `device-run`
requirement needs a `device:` or `owner:` entry.

## Task details

### T1

- Req: REQ-<AREA>-001
- Exit: <observable condition>
- Verify: <named check or command>
