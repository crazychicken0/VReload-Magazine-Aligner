// What a magazine mesh tells by itself: its main shape, and the end of it that shows out of the gun.
import { invert, multiply, transform } from "./math.js";

const ROUND = /bullet|casing|round|shell|cartridge|ammo/i;

export const isRound = (shape) => ROUND.test(shape.name);

/** The name VReload knows a shape by: without the ":0" the mesh gives it. */
export const shapeKey = (name) => name.split(":")[0];

export function bounds(positions, matrix) {
    const low = [Infinity, Infinity, Infinity];
    const high = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < positions.length; i += 3) {
        const p = [positions[i], positions[i + 1], positions[i + 2]];
        (matrix ? transform(matrix, p) : p).forEach((v, k) => {
            low[k] = Math.min(low[k], v);
            high[k] = Math.max(high[k], v);
        });
    }
    return { low, high, center: low.map((v, k) => (v + high[k]) / 2), size: Math.hypot(...low.map((v, k) => high[k] - v)) };
}

/** The magazine's body: its largest shape that isn't a round. */
export function mainShape(shapes) {
    const body = shapes.filter((s) => !isRound(s));
    const from = body.length ? body : shapes;
    return from.reduce((best, s) => (!best || bounds(s.positions).size > bounds(best.positions).size ? s : best), null);
}

function mean(shapes, main) {
    const sum = [0, 0, 0];
    let count = 0;
    for (const shape of shapes) {
        const inMain = multiply(invert(main.inRoot), shape.inRoot);
        for (let i = 0; i < shape.positions.length; i += 3) {
            transform(inMain, [shape.positions[i], shape.positions[i + 1], shape.positions[i + 2]]).forEach((v, k) => (sum[k] += v));
            ++count;
        }
    }
    return sum.map((v) => v / count);
}

/**
 * The magazine's open end in its main shape's own space: the end away from the rounds in its lips, else its lowest.
 * { point, sure }
 */
export function findOpenEnd(shapes, main) {
    const rounds = shapes.filter((s) => s !== main && isRound(s));
    const center = mean([main], main);
    const down = [8, 9, 10].map((i) => -main.inRoot[i]); // the root's "down" in the shape's space
    let way = rounds.length ? center.map((v, i) => v - mean(rounds, main)[i]) : down;
    const length = Math.hypot(...way);
    way = length > 1e-4 ? way.map((v) => v / length) : [0, 0, -1];
    let reach = -Infinity;
    for (let i = 0; i < main.positions.length; i += 3) {
        reach = Math.max(reach, way.reduce((sum, w, k) => sum + w * (main.positions[i + k] - center[k]), 0));
    }
    return { point: center.map((v, k) => v + way[k] * reach), sure: rounds.length > 0 };
}