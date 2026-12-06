// origin: new
import { FrameDecoder } from "../bootloader/decoder";
import { FlashModel } from "../bootloader/flash";
import { buildFrame, parseReport, splitReports } from "../bootloader/protocol";
import { RecoveryDevice } from "./recovery";

export class SimulatedTermination extends Error {}

export class FaultDevice extends RecoveryDevice {
	filter: (payload: Uint8Array) => Uint8Array[] = (payload) => [payload];
	after: (payload: Uint8Array) => void = () => {};
	reply: (command: Uint8Array, answer: Uint8Array | null) => Uint8Array | null = (_, answer) => answer;
	overrideIdentity: string | null = null;
	commands = new Uint32Array(6);
	private assembling = false;
	private decoder = new FrameDecoder({
		reportsIn: 0, reportsDropped: 0, framesDispatched: 0, framesRejected: 0, accumulatorWraps: 0,
	}, 4);

	constructor(flash: FlashModel, fixtureId?: string) {
		super({ flash, appRearmsLatch: false }, fixtureId);
	}

	override get enumerated(): string {
		return this.overrideIdentity ?? super.enumerated;
	}

	override send(report: Uint8Array): Uint8Array | null {
		if (!this.assembling && report[1] !== 3) {
			const command = parseReport(report);
			return command ? this.deliver(command) : null;
		}
		this.decoder.enqueue(report);
		const framed = this.decoder.pump();
		this.assembling = !framed;
		return framed ? this.deliver(framed.subarray(0, -2)) : null;
	}

	private deliver(command: Uint8Array): Uint8Array | null {
		this.commands[command[0]]++;
		let answer: Uint8Array | null = null;
		for (const payload of this.filter(command)) {
			for (const report of splitReports(buildFrame(payload))) answer = super.send(report);
		}
		this.after(command);
		return this.reply(command, answer);
	}
}

export function changeFirstRecord(payload: Uint8Array, fault: string): Uint8Array {
	let at = 1;
	while (at + 5 <= payload.length && payload[at + 3] !== 0) at += payload[at] + 5;
	const end = at + payload[at] + 5;
	const record = payload.slice(at, end);
	const join = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((part) => [...part]));
	switch (fault) {
		case "skipped-record": record[record.length - 1] ^= 1; break;
		case "rejected-record": {
			// Move the first data record below APP_BASE, fixing sum8 so range filtering rejects it.
			const change = record[1] - 0x37;
			record[1] = 0x37;
			record[record.length - 1] += change;
			break;
		}
		case "corrupted-record":
			record[4] ^= 1;
			record[record.length - 1] += (record[4] & 1) ? -1 : 1;
			break;
		case "duplicated-record": return join(payload.slice(0, end), record, payload.slice(end));
		case "truncated-record": return payload.slice(0, end - 1);
		default: throw new Error("unknown record fault");
	}
	return join(payload.slice(0, at), record, payload.slice(end));
}
