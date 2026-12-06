// origin: new
// Two formatters, shared so the real and synthetic tables round the same way.
import { rounded } from "./series";

export const f = (v: number, d = 3): string => (Number.isFinite(v) ? rounded(v, d).toFixed(d) : "—");
export const pctf = (v: number, d = 1): string => `${(v * 100).toFixed(d)} %`;
