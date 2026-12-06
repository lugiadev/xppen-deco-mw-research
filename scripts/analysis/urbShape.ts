// origin: new
// URB submit/complete pairing and stall-boundary structure. Read-only.
import { readPcap } from "../bench/usbpcapReader.ts";

const files = process.argv.slice(2);
for (const f of files) {
	const all = readPcap(f);
	const ep = all.filter((p) => p.endpoint === 0x83);
	const t0 = all[0]!.tUs;
	// info bit0: 1 = PDO->FDO (completion). Verify by payload presence.
	const byInfo = new Map<number, number>();
	let compWithPayload = 0, subWithPayload = 0, compEmpty = 0, subEmpty = 0;
	for (const p of ep) {
		byInfo.set(p.info, (byInfo.get(p.info) ?? 0) + 1);
		if (p.isComplete) (p.payload.length ? compWithPayload++ : compEmpty++);
		else (p.payload.length ? subWithPayload++ : subEmpty++);
	}
	// pair each completion with the nearest preceding submission (same irpId if distinct)
	const subs = new Map<string, number>();
	for (const p of ep) if (!p.isComplete) subs.set(p.irpId.toString(), p.tUs);
	let matched = 0, unmatched = 0, lat: number[] = [];
	for (const p of ep) if (p.isComplete) {
		const s = subs.get(p.irpId.toString());
		if (s === undefined) unmatched++; else { matched++; lat.push((p.tUs - s) / 1000); }
	}
	const distinctIrp = new Set(ep.map((p) => p.irpId.toString())).size;
	lat.sort((a, b) => a - b);
	console.log(`\n=== ${f.split(/[\/]/).pop()} ep83=${ep.length} distinctIrpId=${distinctIrp}`);
	console.log(`  info histogram ${[...byInfo.entries()].map(([k, v]) => `0x${k.toString(16)}:${v}`).join(" ")}`);
	console.log(`  complete: payload=${compWithPayload} empty=${compEmpty} | submit: payload=${subWithPayload} empty=${subEmpty}`);
	console.log(`  pair by irpId matched=${matched} unmatched=${unmatched} | latency ms p50=${lat[Math.floor(lat.length/2)]?.toFixed(3)} p99=${lat[Math.floor(lat.length*0.99)]?.toFixed(3)} max=${lat.at(-1)?.toFixed(3)}`);
	// timeline of first 24 ep83 records
	console.log("  first records (t ms, dir, len, irp):");
	for (const p of ep.slice(0, 12)) console.log(`    ${((p.tUs - t0) / 1000).toFixed(3)} ${p.isComplete ? "C" : "S"} len=${p.payload.length} irp=${p.irpId}`);
	// per-record spacing of completions: histogram of dt (us)
	const c = ep.filter((p) => p.isComplete).map((p) => p.tUs);
	const dt: number[] = [];
	for (let i = 1; i < c.length; i++) dt.push(c[i]! - c[i - 1]!);
	const h = new Map<number, number>();
	for (const d of dt) { const k = Math.round(d / 100) * 100; h.set(k, (h.get(k) ?? 0) + 1); }
	console.log(`  completion dt histogram (µs buckets, top 12): ${[...h.entries()].sort((a,b)=>b[1]-a[1]).slice(0,12).map(([k,v])=>`${k}:${v}`).join(" ")}`);
	console.log(`  dt > 12000 µs: ${dt.filter((d)=>d>12000).length}  max=${Math.max(...dt)}`);
}
