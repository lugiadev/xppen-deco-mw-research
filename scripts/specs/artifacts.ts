// Artifacts: the binary layer. A blob never enters git; its identity does.
// The rule that matters: a manifest whose sha256 does not match the file on disk is worse than no
// manifest, because it makes a wrong binary look registered. Blobs are always hashed whole.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { CONFIG, type Findings } from "./config";
import { read, type Repo, sha256File, sizeOf } from "./discover";
import { type Data, frontMatter, refsOf } from "./records";
import { validate } from "./schemas";

export interface Artifact {
	id: string;
	file: string;
	title: string;
	lifecycle: string;
	sha256: string;
	size: number;
	blob: string | null;
	absent: boolean;
	device: string;
	fwVersion: string;
}

const BLOB_ROOTS = ["artifacts/blobs/", "artifacts/captures/"] as const;
const underRoot = (p: string): boolean => BLOB_ROOTS.some((r) => p.startsWith(r));

export function loadArtifacts(repo: Repo, f: Findings, devices: string[]): Artifact[] {
	const prefix = `${CONFIG.manifestsDir}/`;
	const out: Artifact[] = [];
	const claimedBlobs = new Set<string>();
	const data = new Map<string, Data>();
	for (const file of repo.files) {
		if (!file.startsWith(prefix) || !file.endsWith(".md")) continue;
		if (file.slice(prefix.length) === "README.md") continue;
		const parsed = frontMatter(read(repo, file) ?? "");
		if (!parsed.data) {
			f.error(file, parsed.error ?? "missing front matter");
			continue;
		}
		const d = parsed.data;
		if (d.kind !== "artifact") {
			f.error(file, `artifact manifest must be kind: artifact (found ${String(d.kind)})`);
			continue;
		}
		for (const e of validate("artifact", d)) f.error(file, e);
		const id = String(d.id ?? "");
		const sha = String(d.sha256 ?? "");
		if (!file.slice(prefix.length).startsWith(`${id}-`)) f.error(file, `file name must start with ${id}-`);
		if (sha.length === 64 && id !== `XA-${sha.slice(0, 12)}`) {
			f.error(file, `id ${id} does not match sha256 prefix (expected XA-${sha.slice(0, 12)})`);
		}
		if (data.has(id)) f.error(file, `duplicate artifact id ${id}`);
		data.set(id, d);
		const absent = d.absent === true;
		const blob = typeof d.blob === "string" && d.blob.length ? d.blob.replace(/\\/g, "/") : null;
		if (absent && blob) f.error(file, "absent: true and blob: are mutually exclusive");
		if (!absent && !blob) f.error(file, "either blob: (a path under artifacts/blobs/ or artifacts/captures/) or absent: true");
		if (blob) {
			if (blob.includes("..")) f.error(file, "blob path may not escape the artifact stores");
			else if (!underRoot(blob)) f.error(file, `blob must live under ${BLOB_ROOTS.join(" or ")} (found ${blob})`);
			else if (claimedBlobs.has(blob)) f.error(file, `${blob} is claimed by another manifest (blobs are immutable and single-owner)`);
			else {
				claimedBlobs.add(blob);
				if (!existsSync(join(repo.root, blob))) {
					f.warn(file, `${blob} is not on this machine (blob never committed; mark absent: true if that is intended)`);
				} else {
					const actual = sha256File(repo, blob);
					if (actual !== sha) f.error(file, `blob sha256 is ${actual}, manifest says ${sha}`);
					const size = sizeOf(repo, blob);
					if (size !== Number(d.size)) f.error(file, `blob size is ${size}, manifest says ${String(d.size)}`);
				}
			}
		}
		const device = String(d.device ?? "");
		if (device && !devices.includes(device)) f.error(file, `device ${device} has no record under ${CONFIG.devicesDir}/`);
		for (const dep of refsOf(d.derivedFrom)) if (!data.has(dep) && !repo.files.some((p) => p.startsWith(`${prefix}${dep}-`))) {
			f.warn(file, `derivedFrom names ${dep}, which is not (yet) registered`);
		}
		out.push({
			id,
			file,
			title: String(d.title ?? ""),
			lifecycle: String(d.lifecycle ?? ""),
			sha256: sha,
			size: Number(d.size ?? 0),
			blob,
			absent,
			device,
			fwVersion: String(d.fwVersion ?? ""),
		});
	}
	const ids = new Set(out.map((a) => a.id));
	for (const a of out) {
		for (const dep of refsOf(data.get(a.id)?.derivedFrom)) {
			if (!ids.has(dep) && !repo.files.some((p) => p.startsWith(`${prefix}${dep}-`))) f.error(a.file, `derivedFrom ${dep} does not resolve`);
		}
	}
	// An unregistered blob is a binary nobody can account for. Loud, because it is how a stray dump
	// becomes "the firmware" three sessions later.
	for (const p of repo.all) {
		if (!underRoot(p)) continue;
		if (/(^|\/)(\.gitkeep|README\.md)$/.test(p)) continue;
		if (!claimedBlobs.has(p)) f.error(p, "blob has no manifest under artifacts/manifests/ (identity is the hash)");
	}
	const ignore = read(repo, ".gitignore") ?? "";
	if (!/^artifacts\/blobs\//m.test(ignore)) {
		f.error(".gitignore", `artifacts/blobs/ must be ignored: firmware blobs never enter git`);
	}
	return out.sort((a, b) => a.id.localeCompare(b.id));
}

export const blobCount = (repo: Repo): number =>
	repo.all.filter((p) => underRoot(p) && !/(^|\/)(\.gitkeep|README\.md)$/.test(p)).length;
