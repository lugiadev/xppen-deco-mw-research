// origin: new
import { APP_BASE, ERASE_END, FLASH_BASE, FLASH_SIZE, STORE_BASE, STORE_PAGE_SIZE } from "../bootloader/flash";
import { programFrames } from "../bootloader/deployment";
import { MockBootloader } from "../bootloader/mockDevice";
import { CMD, crc16, eraseRequest, finalizeRequest, infoRequest, rangeCrcRequest } from "../bootloader/protocol";
import { STOCK_SHA256 } from "../bootloader/rollback";
import { MockTransport, Session } from "../bootloader/transport";
import { blank, body, region, spans, validateArtifacts, RC_SHA256, STORE_END, SP_SIZE, type Region } from "./artifacts";
import { Journal, type Event } from "./journal";

const acknowledgement = "image-only";
const boot = "28BD:FFF1";
const app = "28BD:0936";
export class RecoveryDevice extends MockBootloader {
	// This ID belongs to a simulated fixture and must be persisted with its flash checkpoint.
	constructor(options: ConstructorParameters<typeof MockBootloader>[0], readonly fixtureId: string = crypto.randomUUID()) {
		super(options);
		if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(fixtureId)) throw new Error("invalid offline fixture identity");
	}
}

export type Direction = "forward" | "rollback";
export type Result =
	| { status: "complete" | "recorded"; fidelity: "image-only" }
	| { status: "stopped"; reason: string };

type Step = { name: string; verify: () => void; act: () => void; before?: () => void };

class Stop extends Error {}

function requireState(condition: unknown, reason: string): asserts condition {
	if (!condition) throw new Stop(reason);
}

function match(event: Event | undefined, kind: string, value: string): void {
	requireState(event?.kind === kind && event.value === value, "invalid journal transition");
}

export class Recovery {
	private readonly stock: Uint8Array;
	private readonly rc: Uint8Array;

	constructor(stock: Uint8Array, rc: Uint8Array, private readonly journal: Journal) {
		this.stock = Uint8Array.from(stock);
		this.rc = Uint8Array.from(rc);
		validateArtifacts(this.stock, this.rc);
	}

	run(device: RecoveryDevice, direction: Direction, consent: string): Result {
		try {
			requireState(device instanceof RecoveryDevice, "offline mock required");
			requireState(direction === "forward" || direction === "rollback", "unknown direction");
			requireState(consent === acknowledgement, "image-only acknowledgement required");

			const binding = JSON.stringify({
				schema: 1, fixture: device.fixtureId, stock: STOCK_SHA256, forward: RC_SHA256,
			});
			return this.journal.exclusive((events, append) => {
				if (!events.length) {
					requireState(direction === "forward", "no eligible forward transaction");
					this.verifyBoot(device);
					this.verifyImage(new Session(new MockTransport(device)), this.stock, false);
					append({ kind: "bind", value: binding });
				} else {
					match(events.shift(), "bind", binding);
				}

				const session = new Session(new MockTransport(device));
				const split = events.findIndex((event) => event.kind === "rollback");
				const forwardEvents = split < 0 ? events : events.slice(0, split);
				const forward = this.steps(device, session, this.rc, () => this.verifyImage(session, this.stock, false));
				const forwardState = this.replay(forward, forwardEvents);
				if (direction === "forward") {
					requireState(split < 0, "rollback already started");
					return this.advance(device, session, forward, forwardState, append);
				}

				requireState(forwardState.index > 0 || forwardState.dispatched, "no forward mutation recorded");
				const recordedMode = split < 0 ? undefined : events[split].value;
				const mayRetainStock = forwardState.index === 0 && forwardState.dispatched;
				requireState(recordedMode !== "retain-stock" || mayRetainStock, "invalid retain-stock transition");
				const retainStock = split < 0
					? mayRetainStock && this.canRetainStock(device, session)
					: recordedMode === "retain-stock";
				const rollback = retainStock
					? [this.finalizeStep(device, session, this.stock, () => {
						this.verifyImage(session, this.stock, false);
						this.verifyTail(session);
					})]
					: this.steps(device, session, this.stock, () => this.verifyRollbackSource(session));
				const mode = retainStock ? "retain-stock" : acknowledgement;
				if (split >= 0) {
					match(events[split], "rollback", mode);
					return this.advance(device, session, rollback, this.replay(rollback, events.slice(split + 1)), append);
				}

				this.verifyBoot(device);
				if (!retainStock) this.verifyRollbackSource(session);
				append({ kind: "rollback", value: mode });
				return this.advance(device, session, rollback, { index: 0, pending: false, dispatched: false, fingerprint: null }, append);
			});
		} catch (error) {
			if (!(error instanceof Stop)) throw error;
			return { status: "stopped", reason: error.message };
		}
	}

	private replay(steps: Step[], events: Event[]) {
		let index = 0;
		let pending = false;
		let dispatched = false;
		let fingerprint: string | null = null;
		for (const event of events) {
			requireState(index < steps.length, "events after complete");
			if (index === 0 && !pending && !fingerprint && event.kind === "fingerprint") {
				requireState(/^[0-9a-f]{4}:[0-9a-f]{4}$/.test(event.value), "invalid store fingerprint");
				fingerprint = event.value;
			} else if (!pending) {
				requireState(fingerprint, "missing store fingerprint");
				match(event, "intent", steps[index].name);
				pending = true;
			} else if (!dispatched) {
				match(event, "dispatch", steps[index].name);
				dispatched = true;
			} else {
				match(event, "verified", steps[index].name);
				index++;
				pending = false;
				dispatched = false;
			}
		}
		return { index, pending, dispatched, fingerprint };
	}

	private advance(device: RecoveryDevice, session: Session, steps: Step[],
		state: ReturnType<Recovery["replay"]>, append: (event: Event) => void): Result {
		if (state.index === steps.length) {
			requireState(device.mode === "app" && device.enumerated === app, "application enumeration lost");
			return { status: "recorded", fidelity: "image-only" };
		}
		this.verifyBoot(device);
		if (state.index === 0 && !state.dispatched) {
			const pages = [STORE_BASE, STORE_BASE + STORE_PAGE_SIZE].map((address) =>
				this.readCrc(session, address, STORE_PAGE_SIZE).toString(16).padStart(4, "0"));
			const value = pages.join(":");
			if (state.fingerprint) requireState(state.fingerprint === value, "store changed since fingerprint");
			else append({ kind: "fingerprint", value });
		}
		for (let index = state.index; index < steps.length; index++) {
			const step = steps[index];
			const pending = state.pending && index === state.index;
			if (pending && state.dispatched) {
				requireState(step.name !== "finalize", "finalization outcome ambiguous");
			} else {
				requireState(device.mode === "boot" && device.enumerated === boot, "bootloader inaccessible");
				step.before?.();
				if (!pending) append({ kind: "intent", value: step.name });
				append({ kind: "dispatch", value: step.name });
				step.act();
			}
			step.verify();
			append({ kind: "verified", value: step.name });
		}
		return { status: "complete", fidelity: "image-only" };
	}

	private verifyBoot(device: RecoveryDevice): void {
		requireState(device.mode === "boot" && device.enumerated === boot, "bootloader inaccessible or wrong device");
		const session = new Session(new MockTransport(device));
		const info = session.request(infoRequest());
		requireState(info?.length === 3 && info[0] === CMD.info && info[1] === 1 && info[2] === 0, "unknown bootloader info reply");
		this.verify(session, [region(this.stock, FLASH_BASE, APP_BASE)], 2);
		this.verifyTail(session);
	}

	private verifyTail(session: Session): void {
		this.verify(session, [region(this.stock, ERASE_END, FLASH_BASE + FLASH_SIZE)], 2);
	}

	private readCrc(session: Session, address: number, length: number): number {
		for (let i = 0; i < 3; i++) {
			const answer = session.request(rangeCrcRequest(address, length));
			if (answer === null) continue;
			requireState(answer.length === 3 && answer[0] === CMD.rangeCrc, "unknown CRC reply");
			return answer[1] | (answer[2] << 8);
		}
		throw new Stop(`verification timeout at 0x${address.toString(16)}`);
	}

	private matches(session: Session, expected: Region, size?: number): boolean {
		return spans(expected, size).every(({ address, bytes }) =>
			this.readCrc(session, address, bytes.length) === crc16(bytes));
	}

	private verify(session: Session, regions: Region[], size?: number): void {
		for (const target of regions) {
			requireState(this.matches(session, target, size), `CRC mismatch at 0x${target.address.toString(16)}`);
		}
	}

	private verifyImage(session: Session, image: Uint8Array, erasedSp: boolean): void {
		this.verify(session, body(image), 2);
		const sp = erasedSp ? blank(APP_BASE, APP_BASE + SP_SIZE) : region(image, APP_BASE, APP_BASE + SP_SIZE);
		this.verify(session, [sp, region(image, APP_BASE + 4, APP_BASE + 8)], 2);
	}

	private canRetainStock(device: RecoveryDevice, session: Session): boolean {
		this.verifyBoot(device);
		return this.matches(session, region(this.stock, APP_BASE, APP_BASE + SP_SIZE), 2) &&
			body(this.stock).every((target) => this.matches(session, target, 2));
	}

	private finalizeStep(device: RecoveryDevice, session: Session, image: Uint8Array, before: () => void): Step {
		return {
			name: "finalize",
			before,
			act: () => { session.request(finalizeRequest()); },
			verify: () => {
				requireState(device.mode === "app" && device.enumerated === app, "application enumeration absent or ambiguous");
				// This independent post-transition observation is available only in the simulator.
				for (const target of [region(image, FLASH_BASE, STORE_BASE), region(image, STORE_END, FLASH_BASE + FLASH_SIZE)]) {
					const actual = device.flash.read(target.address, target.bytes.length);
					requireState(actual.every((byte, index) => byte === target.bytes[index]), "model flash changed during finalize");
				}
			},
		};
	}

	private verifyRollbackSource(session: Session): void {
		if (!this.matches(session, blank(APP_BASE, APP_BASE + SP_SIZE), 2)) {
			this.verifyImage(session, this.rc, false);
		}
	}

	private steps(device: RecoveryDevice, session: Session, image: Uint8Array, verifySource: () => void): Step[] {
		const blankSp = () => this.verify(session, [blank(APP_BASE, APP_BASE + SP_SIZE)], 2);
		const erasedStore = () => this.verify(session, [blank(STORE_BASE, STORE_END)], 2);
		const writes = body(image).map((target): Step => ({
			name: `body:${target.address.toString(16)}`,
			before: blankSp,
			act: () => {
				for (const frame of programFrames(target.address, target.bytes)) session.request(frame);
			},
			verify: () => {
				this.verify(session, [target]);
				blankSp();
			},
		}));
		const sp = region(image, APP_BASE, APP_BASE + SP_SIZE);
		return [
			{
				name: "erase",
				before: verifySource,
				act: () => { session.request(eraseRequest()); },
				verify: () => {
					blankSp();
					this.verify(session, [blank(APP_BASE, ERASE_END)]);
				},
			},
			...writes,
			{
				name: "arm-sp",
				before: () => {
					this.verifyImage(session, image, true);
					erasedStore();
					this.verifyTail(session);
				},
				act: () => { session.request(programFrames(APP_BASE, sp.bytes)[0]); },
				verify: () => this.verify(session, [sp], 2),
			},
			this.finalizeStep(device, session, image, () => {
				this.verifyImage(session, image, false);
				erasedStore();
					this.verifyTail(session);
			}),
		];
	}
}
