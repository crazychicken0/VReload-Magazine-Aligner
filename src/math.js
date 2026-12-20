// 4x4 matrices as arrays of 16 numbers, row by row, applied to column points (M * p). Plain, so they're tested without
// three.js.

export const identity = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export function multiply(a, b) {
    const out = new Array(16).fill(0);
    for (let r = 0; r < 4; ++r) {
        for (let c = 0; c < 4; ++c) {
            for (let k = 0; k < 4; ++k) {
                out[r * 4 + c] += a[r * 4 + k] * b[k * 4 + c];
            }
        }
    }
    return out;
}

/** A matrix from a rotation (9 numbers, row by row), a translation and a scale. */
export function compose(r, t, s = 1) {
    return [r[0] * s, r[1] * s, r[2] * s, t[0], r[3] * s, r[4] * s, r[5] * s, t[1], r[6] * s, r[7] * s, r[8] * s, t[2], 0, 0, 0, 1];
}

/** The inverse of a turn, a move and an even scale. */
export function invert(m) {
    const s2 = m[0] * m[0] + m[4] * m[4] + m[8] * m[8];
    const r = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]].map((v) => v / s2);
    const t = [m[3], m[7], m[11]];
    const back = [0, 1, 2].map((i) => -(r[i * 3] * t[0] + r[i * 3 + 1] * t[1] + r[i * 3 + 2] * t[2]));
    return [r[0], r[1], r[2], back[0], r[3], r[4], r[5], back[1], r[6], r[7], r[8], back[2], 0, 0, 0, 1];
}

export function transform(m, p) {
    return [0, 4, 8].map((r) => m[r] * p[0] + m[r + 1] * p[1] + m[r + 2] * p[2] + m[r + 3]);
}

/** The same turn and move without its scale. */
export function withoutScale(m) {
    const s = Math.hypot(m[0], m[4], m[8]) || 1;
    return m.map((v, i) => (i % 4 < 3 && i < 12 ? v / s : v));
}

/**
 * A VReload hold: where the shape is in the wrist's space. The game keeps a rotation's rows as where the x, y and z axes
 * point, which are this matrix's columns.
 */
export function toHold(m) {
    const n = withoutScale(m);
    return { position: [n[3], n[7], n[11]], rotation: [0, 1, 2].map((c) => [n[c], n[4 + c], n[8 + c]]) };
}

export function fromHold({ position, rotation }) {
    const columns = rotation;
    return compose([0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => columns[c][r])), position);
}

/** Whether the rows are three unit axes square to each other and right-handed, as VReload asks of a hold. */
export function isTurn(rows) {
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const [x, y, z] = rows;
    const cross = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
    const close = (a, b, by) => Math.abs(a - b) < by;
    return close(Math.sqrt(dot(x, x)), 1, 0.02) && close(Math.sqrt(dot(y, y)), 1, 0.02) && close(dot(x, y), 0, 0.02) && cross.every((v, i) => close(v, z[i], 0.02));
}