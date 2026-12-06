// origin: derived-upstream (shmkle/TemporalResampler v1.5.1 Kalman1D & Matrix, GPL-3.0)
// Minimal 6-state constant-jerk 1D Kalman predictor ported from TemporalResampler.cs.

function identity(n: number): number[][] {
	return Array.from({ length: n }, (_, i) => Array.from({ length: n }, (__, j) => (i === j ? 1 : 0)));
}

function transpose(a: number[][]): number[][] {
	const r = a.length;
	const c = a[0]!.length;
	return Array.from({ length: c }, (_, j) => Array.from({ length: r }, (__, i) => a[i]![j]!));
}

function addMat(a: number[][], b: number[][]): number[][] {
	return a.map((row, i) => row.map((v, j) => v + b[i]![j]!));
}

function mulMat(a: number[][], b: number[][]): number[][] {
	const r = a.length;
	const c = b[0]!.length;
	const kLen = b.length;
	const out = Array.from({ length: r }, () => Array(c).fill(0));
	for (let i = 0; i < r; i++) {
		for (let k = 0; k < kLen; k++) {
			const aik = a[i]![k]!;
			if (aik === 0) continue;
			for (let j = 0; j < c; j++) out[i]![j]! += aik * b[k]![j]!;
		}
	}
	return out;
}

function matVec(a: number[][], v: number[]): number[] {
	return a.map((row) => row.reduce((acc, val, j) => acc + val * v[j]!, 0));
}

function inv2(m: number[][]): number[][] {
	const det = m[0]![0]! * m[1]![1]! - m[0]![1]! * m[1]![0]!;
	if (Math.abs(det) < 1e-18) return identity(2);
	const inv = 1 / det;
	return [
		[m[1]![1]! * inv, -m[0]![1]! * inv],
		[-m[1]![0]! * inv, m[0]![0]! * inv],
	];
}

export class Kalman1D {
	private readonly states = 6;
	private readonly scaleConst: number[][];
	private lastMeasuredPos: number;
	private x: number[];
	private P: number[][];
	private readonly R = [
		[0.0001, 0],
		[0, 0.0001],
	];

	constructor(initialPosition: number) {
		this.lastMeasuredPos = initialPosition;
		this.scaleConst = Array.from({ length: this.states }, () => Array(this.states).fill(0));
		for (let i = 0; i < this.states; i++) {
			let facN = 1;
			let facI = 0;
			for (let j = i; j < this.states; j++) {
				this.scaleConst[i]![j] = 1 / facN;
				facI++;
				facN *= facI;
			}
		}
		this.x = Array(this.states).fill(0);
		this.x[0] = initialPosition;
		this.P = identity(this.states);
	}

	update(measuredPos: number, dt: number): number {
		const measuredVel = (measuredPos - this.lastMeasuredPos) / dt;
		this.lastMeasuredPos = measuredPos;
		const z = [measuredPos, measuredVel];
		const A = Array.from({ length: this.states }, () => Array(this.states).fill(0));
		for (let i = 0; i < this.states; i++) {
			let timePow = 1;
			for (let j = i; j < this.states; j++) {
				A[i]![j] = timePow * this.scaleConst[i]![j]!;
				timePow *= dt;
			}
		}
		const xPred = matVec(A, this.x);
		const PPred = addMat(mulMat(mulMat(A, this.P), transpose(A)), identity(this.states));
		const S = [
			[PPred[0]![0]! + this.R[0]![0]!, PPred[0]![1]! + this.R[0]![1]!],
			[PPred[1]![0]! + this.R[1]![0]!, PPred[1]![1]! + this.R[1]![1]!],
		];
		const SInv = inv2(S);
		const K = Array.from({ length: this.states }, (_, i) => [
			PPred[i]![0]! * SInv[0]![0]! + PPred[i]![1]! * SInv[1]![0]!,
			PPred[i]![0]! * SInv[0]![1]! + PPred[i]![1]! * SInv[1]![1]!,
		]);
		const innov0 = z[0]! - xPred[0]!;
		const innov1 = z[1]! - xPred[1]!;
		this.x = xPred.map((v, i) => v + K[i]![0]! * innov0 + K[i]![1]! * innov1);
		const IKH = identity(this.states);
		for (let i = 0; i < this.states; i++) {
			IKH[i]![0]! -= K[i]![0]!;
			IKH[i]![1]! -= K[i]![1]!;
		}
		this.P = mulMat(IKH, PPred);
		let res = 0;
		for (let j = 0; j < this.states; j++) res += A[0]![j]! * this.x[j]!;
		return res;
	}
}
