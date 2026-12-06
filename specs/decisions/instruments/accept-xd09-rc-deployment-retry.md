Acceptance instrument — XD-09

Owner: Larpbase (He/Him)
Date: 2026-12-09
Decision: specs/decisions/XD-09-rc-deployment-retry.md

Owner statement, verbatim:

The owner confirms that the tablet is fully functional again after stock restoration.

Further owner text from the same message, verbatim:

Complete the focused correction to the erase-result handling using the actual hardware evidence obtained during the successful recovery.

An absent erase response is an ambiguous outcome, not proof of failure or success. Require independent verification before proceeding. Never blindly repeat an erase.

Do not reuse a consumed single-transaction grant.

Once these requirements are satisfied, proceed with the authorized Performance RC installation and physical validation.

If validation fails, prioritize stock restoration when recovery remains available and verified. Stop on any ambiguous destructive operation or loss of recovery access.

Scope confirmed by the owner in the same statement:

- Target firmware artifacts/builds/rc-e8443d821d31.bin, sha256
  e8443d821d314bda1a86e462dff63ec877f4db5c0c98e7a7baabdd39e72ee33c.
- One forward transaction. Stock restoration is authorised at any point if validation fails.
- Absent erase reply must be resolved by independent verification, never by repeating the erase.

Recorded by the agent from the owner's message in this session. The quoted text is the owner's, not a paraphrase.
