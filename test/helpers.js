// Builds small Fallout 4 meshes and archives, so the tests need no files of the game's.
import { deflateSync } from "node:zlib";

class Writer {
    constructor() {
        this.parts = [];
    }
    add(size, write) {
        const part = Buffer.alloc(size);
        write(part);
        this.parts.push(part);
        return this;
    }
    u8 = (v) => this.add(1, (b) => b.writeUInt8(v));
    u16 = (v) => this.add(2, (b) => b.writeUInt16LE(v));
    u32 = (v) => this.add(4, (b) => b.writeUInt32LE(v));
    i32 = (v) => this.add(4, (b) => b.writeInt32LE(v));
    u64 = (v) => this.add(8, (b) => b.writeBigUInt64LE(BigInt(v)));
    floats = (...values) => values.reduce((w, v) => w.add(4, (b) => b.writeFloatLE(v)), this);
    bytes(data) {
        this.parts.push(Buffer.from(data));
        return this;
    }
    short = (text) => this.u8(text.length + 1).bytes(`${text}\0`);
    sized = (text) => this.u32(text.length).bytes(text);
    done = () => Buffer.concat(this.parts);
}

const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];

function object(name, { t = [0, 0, 0], r = IDENTITY, s = 1 }) {
    return new Writer()
        .i32(name)
        .u32(0)
        .i32(-1)
        .u32(14)
        .floats(...t, ...r, s)
        .i32(-1);
}

/** A mesh: a root node with the shapes under it. shapes: [{ name, positions: [[x, y, z]], t, r, s }], whole numbers of vertices. */
export function makeNif(root, shapes, { bs = 130, half = false } = {}) {
    const blocks = [["NiNode", shapes.reduce((w, _, i) => w.i32(i + 1), object(0, root).u32(shapes.length)).done()]];
    shapes.forEach((shape, i) => {
        const count = shape.positions.length;
        const stride = half ? 8 : 16;
        const flags = half ? 0x1n : 0x401n;
        const w = object(i + 1, shape)
            .floats(0, 0, 0, 1)
            .i32(-1)
            .i32(-1)
            .i32(-1)
            .u64((flags << 44n) | BigInt(stride / 4))
            .u32(count - 2)
            .u16(count)
            .u32(count * stride + (count - 2) * 6);
        for (const p of shape.positions) {
            half ? [...p, 0].forEach((v) => w.u16(toHalf(v))) : w.floats(...p, 0);
        }
        for (let t = 0; t < count - 2; ++t) {
            w.u16(0)
                .u16(t + 1)
                .u16(t + 2);
        }
        blocks.push(["BSTriShape", w.done()]);
    });
    const types = [...new Set(blocks.map(([kind]) => kind))];
    const names = [root.name, ...shapes.map((s) => s.name)];
    const w = new Writer().bytes("Gamebryo File Format, Version 20.2.0.7\n").u32(0x14020007).u8(1).u32(12).u32(blocks.length).u32(bs).short("");
    bs > 130 ? w.u32(0) : w.short("");
    w.short("").short("").u16(types.length);
    types.forEach((kind) => w.sized(kind));
    blocks.forEach(([kind]) => w.u16(types.indexOf(kind)));
    blocks.forEach(([, data]) => w.u32(data.length));
    w.u32(names.length).u32(64);
    names.forEach((name) => w.sized(name));
    w.u32(0);
    blocks.forEach(([, data]) => w.bytes(data));
    return new Uint8Array(w.done());
}

function toHalf(v) {
    if (v === 0) {
        return 0;
    }
    const exponent = Math.floor(Math.log2(Math.abs(v)));
    return ((v < 0 ? 1 : 0) << 15) | ((exponent + 15) << 10) | Math.round((Math.abs(v) / 2 ** exponent - 1) * 1024);
}

/** An archive of files: [{ name, data, packed }]. */
export function makeBa2(files, { version = 1, kind = "GNRL" } = {}) {
    const stored = files.map((f) => (f.packed ? deflateSync(f.data) : Buffer.from(f.data)));
    let at = 24 + files.length * 36;
    const records = new Writer();
    files.forEach((f, i) => {
        records
            .u32(0)
            .bytes("nif\0")
            .u32(0)
            .u32(0)
            .u64(at)
            .u32(f.packed ? stored[i].length : 0)
            .u32(f.data.length)
            .u32(0xbaadf00d);
        at += stored[i].length;
    });
    const w = new Writer().bytes("BTDX").u32(version).bytes(kind).u32(files.length).u64(at).bytes(records.done());
    stored.forEach((data) => w.bytes(data));
    files.forEach((f) => w.u16(f.name.length).bytes(f.name));
    return new Blob([w.done()]);
}
