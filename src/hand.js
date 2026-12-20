// The left hand as FRIK draws it: the game's hand mesh bent by the finger bones recorded in the game, and before the
// game's mesh is loaded, a simple one built from those bones.
import { invert, multiply, transform } from "./math.js";

export const HAND_MESH = "meshes/actors/character/characterassets/malehands.nif";

/**
 * The hand mesh in the wrist's space. shapes: readNif of MaleHands.nif; bones: { LArm_Finger11: 4x4 in the wrist's space }.
 * Keeps the left hand and its forearm.
 */
export function poseHand(shapes, bones) {
    const shape = shapes.find((s) => s.skin?.some((b) => b.name === "LArm_Hand"));
    if (!shape) {
        throw new Error("the hand mesh has no LArm_Hand bone");
    }
    const wrist = shape.skin.find((b) => b.name === "LArm_Hand");
    const wristBack = invert(wrist.inRoot);
    // a bone with no recorded pose (the forearm's) stays where the mesh was made
    const matrices = shape.skin.map((b) => {
        if (!b.name.startsWith("LArm_")) {
            return null;
        }
        return multiply(b.name === "LArm_Hand" ? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] : (bones[b.name] ?? multiply(wristBack, b.inRoot)), b.skinToBone);
    });
    const count = shape.positions.length / 3;
    const positions = new Float32Array(shape.positions.length);
    const isLeft = new Uint8Array(count);
    for (let i = 0; i < count; ++i) {
        const p = [shape.positions[i * 3], shape.positions[i * 3 + 1], shape.positions[i * 3 + 2]];
        let total = 0;
        const sum = [0, 0, 0];
        for (let k = 0; k < 4; ++k) {
            const weight = shape.weights[i * 4 + k];
            const matrix = matrices[shape.bones[i * 4 + k]];
            if (weight > 0 && matrix) {
                transform(matrix, p).forEach((v, axis) => (sum[axis] += v * weight));
                total += weight;
            }
        }
        if (total > 0.5) {
            isLeft[i] = 1;
            positions.set(sum.map((v) => v / total), i * 3);
        }
    }
    const indices = [];
    for (let i = 0; i < shape.indices.length; i += 3) {
        const triangle = [shape.indices[i], shape.indices[i + 1], shape.indices[i + 2]];
        if (triangle.every((v) => isLeft[v])) {
            indices.push(...triangle);
        }
    }
    return { positions, indices: new Uint32Array(indices) };
}

const origin = (m) => [m[3], m[7], m[11]];

/** The simple hand: [from, to, radius] of each piece, in the wrist's space. */
export function simpleHand(bones) {
    const pieces = [];
    const wrist = [0, 0, 0];
    for (let finger = 1; finger <= 5; ++finger) {
        const joints = [1, 2, 3].map((n) => origin(bones[`LArm_Finger${finger}${n}`]));
        const radius = finger === 1 ? 0.75 : finger === 5 ? 0.5 : 0.6;
        // the last bone's far end isn't a bone: as far on as most of the one before it
        const last = joints[2].map((v, i) => v + (v - joints[1][i]) * 0.9);
        pieces.push([wrist, joints[0], radius * 1.5], [joints[0], joints[1], radius], [joints[1], joints[2], radius * 0.95], [joints[2], last, radius * 0.85]);
    }
    const middle = origin(bones.LArm_Finger31);
    pieces.push([wrist, middle.map((v) => -v * 0.9), 1.5]);
    return pieces;
}

/** The middle of the palm, as VReload has it: between the wrist and the middle finger's knuckle. */
export const palm = (bones) => origin(bones.LArm_Finger31).map((v) => v / 2);