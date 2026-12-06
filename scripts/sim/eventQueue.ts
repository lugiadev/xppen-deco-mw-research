// origin: new — a binary min-heap over (time, seq). Stable for identical times, which keeps a run
// reproducible when two events land on the same microsecond.

export interface Ev<T> {
	t: number;
	seq: number;
	kind: T;
	data?: unknown;
}

export class EventQueue<T extends string> {
	private a: Ev<T>[] = [];
	private seq = 0;

	get size(): number {
		return this.a.length;
	}

	at(t: number, kind: T, data?: unknown): void {
		const ev: Ev<T> = { t, seq: this.seq++, kind, data };
		const a = this.a;
		a.push(ev);
		let i = a.length - 1;
		while (i > 0) {
			const p = (i - 1) >> 1;
			if (less(a[i]!, a[p]!)) {
				[a[i], a[p]] = [a[p]!, a[i]!];
				i = p;
			} else break;
		}
	}

	pop(): Ev<T> | undefined {
		const a = this.a;
		if (!a.length) return undefined;
		const top = a[0];
		const last = a.pop()!;
		if (a.length) {
			a[0] = last;
			let i = 0;
			for (;;) {
				const l = 2 * i + 1;
				const r = l + 1;
				let m = i;
				if (l < a.length && less(a[l]!, a[m]!)) m = l;
				if (r < a.length && less(a[r]!, a[m]!)) m = r;
				if (m === i) break;
				[a[i], a[m]] = [a[m]!, a[i]!];
				i = m;
			}
		}
		return top;
	}
}

function less<T>(x: Ev<T>, y: Ev<T>): boolean {
	return x.t !== y.t ? x.t < y.t : x.seq < y.seq;
}
