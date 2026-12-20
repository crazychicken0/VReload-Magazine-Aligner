// Reads the meshes of a Fallout 4 .nif (20.2.0.7, BS version 130 to 139): the node tree, the shapes and their skins.
import { compose, identity, multiply } from "./math.js";

const NODES = new Set(["NiNode", "BSFadeNode", "BSLeafAnimNode", "BSOrderedNode", "BSMultiBoundNode", "BSValueNode", "NiSwitchNode"]);
const SHAPES = new Set(["BSTriShape", "BSSubIndexTriShape", "BSMeshLODTriShape"]);

class Reader {
    constructor(view, at = 0) {
        this.view = view;
        this.at = at;
    }
    u8() {
        return this.view.getUint8(this.at++);
    }
    u16() {
        this.at += 2;
        return this.view.getUint16(this.at - 2, true);
    }
    u32() {
        this.at += 4;
        return this.view.getUint32(this.at - 4, true);
    }
    i32() {
        this.at += 4;
        return this.view.getInt32(this.at - 4, true);
    }
    f32() {
        this.at += 4;
        return this.view.getFloat32(this.at - 4, true);
    }
    floats(n) {
        return Array.from({ length: n }, () => this.f32());
    }
    text(n) {
        const bytes = new Uint8Array(this.view.buffer, this.view.byteOffset + this.at, n);
        this.at += n;
        return new TextDecoder("windows-1252").decode(bytes).replace(/\0+$/, "");
    }
}

export function half(v) {
    const sign = v & 0x8000 ? -1 : 1;
    const exponent = (v >> 10) & 0x1f;
    const fraction = v & 0x3ff;
    if (exponent === 0) {
        return sign * fraction * 2 ** -24;
    }
    return exponent === 31 ? (fraction ? NaN : sign * Infinity) : sign * (1 + fraction / 1024) * 2 ** (exponent - 15);
}

function readObject(r, strings) {
    const name = r.i32();
    const extras = r.u32();
    r.at += extras * 4 + 4 + 4; // the extra data, the controller, the flags
    const t = r.floats(3);
    const rotation = r.floats(9);
    const s = r.f32();
    r.at += 4; // the collision
    return { name: strings[name] ?? "", local: compose(rotation, t, s) };
}

function readShape(r, strings) {
    const shape = readObject(r, strings);
    r.at += 16; // the bound
    shape.skin = r.i32();
    r.at += 8; // the shader and the alpha
    const low = r.u32();
    const high = r.u32();
    const stride = (low & 0xf) * 4;
    const flags = high >>> 12; // bits 44 and up
    const skinAt = ((low >>> 28) & 0xf) * 4;
    const triangles = r.u32();
    const count = r.u16();
    const size = r.u32();
    shape.positions = new Float32Array(count * 3);
    shape.indices = new Uint16Array(triangles * 3);
    if (!size || !stride) {
        shape.positions = new Float32Array(0);
        shape.indices = new Uint16Array(0);
        return shape;
    }
    const base = r.at;
    const full = (flags & 0x400) !== 0;
    const skinned = (flags & 0x40) !== 0;
    if (skinned) {
        shape.weights = new Float32Array(count * 4);
        shape.bones = new Uint8Array(count * 4);
    }
    for (let i = 0; i < count; ++i) {
        const at = base + i * stride;
        for (let k = 0; k < 3; ++k) {
            shape.positions[i * 3 + k] = full ? r.view.getFloat32(at + k * 4, true) : half(r.view.getUint16(at + k * 2, true));
        }
        for (let k = 0; skinned && k < 4; ++k) {
            shape.weights[i * 4 + k] = half(r.view.getUint16(at + skinAt + k * 2, true));
            shape.bones[i * 4 + k] = r.view.getUint8(at + skinAt + 8 + k);
        }
    }
    r.at = base + count * stride;
    for (let i = 0; i < shape.indices.length; ++i) {
        shape.indices[i] = r.u16();
    }
    return shape;
}

function readBlock(kind, r, strings) {
    if (NODES.has(kind)) {
        const node = readObject(r, strings);
        node.children = Array.from({ length: r.u32() }, () => r.i32());
        return node;
    }
    if (SHAPES.has(kind)) {
        return readShape(r, strings);
    }
    if (kind === "BSSkin::Instance") {
        r.at += 4; // the skeleton's root
        const data = r.i32();
        return { data, boneNodes: Array.from({ length: r.u32() }, () => r.i32()) };
    }
    if (kind === "BSSkin::BoneData") {
        return {
            skinToBone: Array.from({ length: r.u32() }, () => {
                r.at += 16; // the bound
                const rotation = r.floats(9);
                const t = r.floats(3);
                return compose(rotation, t, r.f32());
            }),
        };
    }
    return {};
}

function parseBlocks(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const end = bytes.indexOf(10);
    const header = end > 0 && end < 80 ? new TextDecoder().decode(bytes.subarray(0, end)) : "";
    if (!header.startsWith("Gamebryo File Format")) {
        throw new Error("not a .nif mesh");
    }
    const r = new Reader(view, end + 1);
    const version = r.u32();
    r.u8(); // the byte order
    r.u32(); // the user version
    const count = r.u32();
    const bs = r.u32();
    if (version !== 0x14020007 || bs < 130 || bs > 139) {
        throw new Error(`a mesh for another game (BS version ${bs}; Fallout 4's is 130)`);
    }
    r.text(r.u8()); // the author
    if (bs > 130) {
        r.u32();
    } else {
        r.text(r.u8()); // the process script
    }
    r.text(r.u8()); // the export script
    r.text(r.u8()); // the longest path
    const types = Array.from({ length: r.u16() }, () => r.text(r.u32()));
    const kinds = Array.from({ length: count }, () => types[r.u16() & 0x7fff]);
    const sizes = Array.from({ length: count }, () => r.u32());
    const stringCount = r.u32();
    r.u32(); // the longest string
    const strings = Array.from({ length: stringCount }, () => r.text(r.u32()));
    const groups = r.u32();
    r.at += groups * 4;
    const blocks = [];
    let at = r.at;
    for (let i = 0; i < count; ++i) {
        blocks.push({ kind: kinds[i], ...readBlock(kinds[i], new Reader(view, at), strings) });
        at += sizes[i];
    }
    return blocks;
}

/**
 * The shapes of a mesh: { name, inRoot (the shape's place in the file's root node), positions, indices, and for a skinned
 * one weights, bones, skin: [{ name, skinToBone, inRoot }] }.
 */
export function readNif(bytes) {
    const blocks = parseBlocks(bytes);
    const places = new Map();
    const shapes = [];
    const visit = (index, parent) => {
        const block = blocks[index];
        if (!block?.local || places.has(index)) {
            return;
        }
        // where the root itself is moved to counts too: the game attaches it as it is
        const here = multiply(parent, block.local);
        places.set(index, here);
        if (block.positions) {
            shapes.push({ ...block, inRoot: here });
        }
        for (const child of block.children ?? []) {
            visit(child, here);
        }
    };
    visit(0, identity());
    for (const shape of shapes) {
        const instance = blocks[shape.skin];
        const data = blocks[instance?.data];
        shape.skin = data?.skinToBone
            ? instance.boneNodes.map((node, i) => ({ name: blocks[node]?.name ?? "", skinToBone: data.skinToBone[i], inRoot: places.get(node) ?? identity() }))
            : null;
    }
    return shapes.filter((s) => s.positions.length);
}