// origin: new — the link the transaction talks through, and the mock's end of it.
import {
	buildFrame,
	infoRequest,
	parseInfoReply,
	parseRangeCrcReply,
	parseReport,
	rangeCrcRequest,
	splitReports,
	type InfoReply,
} from "./protocol";

export interface Transport {
	/** Send one frame; the transport is responsible for its own 64-byte report splitting. */
	send(frame: Uint8Array): void;
	/** Next IN report, or null when the device has said nothing. */
	poll(): Uint8Array | null;
	/** What the device is enumerating as right now: "28BD:FFF1", "28BD:0936", or "". */
	identity(): string;
}

export class MockTransport implements Transport {
	private queue: Uint8Array[] = [];

	constructor(private readonly device: { send(report: Uint8Array): Uint8Array | null; enumerated: string }) {}

	send(frame: Uint8Array): void {
		for (const report of splitReports(frame)) {
			const reply = this.device.send(report);
			if (reply) this.queue.push(reply);
		}
	}

	poll(): Uint8Array | null {
		return this.queue.shift() ?? null;
	}

	identity(): string {
		return this.device.enumerated;
	}
}

/** One request/response exchange. A null reply means the device said nothing at all. */
export class Session {
	constructor(private readonly transport: Transport) {}

	/** Send a frame and wait for its reply; null means the device said nothing. */
	request(payload: Uint8Array): Uint8Array | null {
		this.transport.send(buildFrame(payload));
		const report = this.transport.poll();
		if (!report) return null;
		return parseReport(report);
	}

	info(): InfoReply | null {
		const reply = this.request(infoRequest());
		return reply ? parseInfoReply(reply) : null;
	}

	rangeCrc(address: number, length: number): number | null {
		const reply = this.request(rangeCrcRequest(address, length));
		return reply ? parseRangeCrcReply(reply) : null;
	}
}
