// origin: new — see specs/results/2026-12-08-i1-build-pipeline/README.md
// Patch registry. Each entry is declarative: named ops at absolute addresses, bytes, and a
// reason. No patch reaches into the stock file to edit it; the patcher copies and overwrites.
//
// The registry starts with `identity` on purpose. Until a build that changes nothing comes out
// byte-identical and passes the verifier, no patch that changes something is worth believing.

import type { Patch } from "./patch";
import { diagnosticCounter } from "../patches/diagnosticCounter";
import { headervalidate } from "../patches/headervalidate";
import { emitter } from "../patches/emitter/emitter";
import { rc } from "../patches/rc/rc";

export const PATCHES: Patch[] = [
	{
		id: "identity",
		title: "zero ops (determinism proof)",
		description:
			"No operations. Proves the pipeline is deterministic: the output must hash to the stock image, the verifier must report zero changed bytes, and a second run must produce the same bytes.",
		ops: [],
	},
	diagnosticCounter,
	headervalidate,
	emitter,
	rc,
];

export function getPatch(id: string): Patch {
	const patch = PATCHES.find((p) => p.id === id);
	if (!patch) throw new Error(`unknown patch: ${id} (known: ${PATCHES.map((p) => p.id).join(", ")})`);
	return patch;
}
