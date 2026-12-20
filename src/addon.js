// VReload's magazine add-on: Data\F4SE\Plugins\VReload\Magazines\<name>.toml, as text and as a .zip a mod manager installs.
import { parse } from "smol-toml";
import { isTurn } from "./math.js";

const key = (name) => (/^[A-Za-z0-9_-]+$/.test(name) ? name : JSON.stringify(name));
const number = (v, digits) => {
    const text = (Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v).toFixed(digits);
    return text;
};
const list = (values, digits) => `[${values.map((v) => number(v, digits)).join(", ")}]`;

/** magazines: [{ shape, end: [x, y, z], hold: { position, rotation } | null }] */
export function writeToml(magazines, title) {
    const lines = [`# ${title.replace(/\s+/g, " ")}: magazines for VReload, made with VReload Magazine Aligner`, "", "# each magazine's open end, in its shape's own space", "[Magazines]"];
    for (const m of magazines) {
        lines.push(`${key(m.shape)} = ${list(m.end, 3)}`);
    }
    const held = magazines.filter((m) => m.hold);
    if (held.length) {
        lines.push("", "# how the hand holds each: the shape in the wrist's space", "[Holds]");
        for (const m of held) {
            lines.push(`${key(m.shape)} = { position = ${list(m.hold.position, 3)}, rotation = [${m.hold.rotation.map((row) => list(row, 5)).join(", ")}] }`);
        }
    }
    return lines.join("\n") + "\n";
}

const isPoint = (v) => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === "number" && Number.isFinite(n));

export function readToml(text) {
    const data = parse(text);
    const out = new Map();
    for (const [shape, end] of Object.entries(data.Magazines ?? {})) {
        if (isPoint(end)) {
            out.set(shape.toLowerCase(), { shape, end, hold: null });
        }
    }
    for (const [shape, hold] of Object.entries(data.Holds ?? {})) {
        const entry = out.get(shape.toLowerCase());
        if (entry && isPoint(hold?.position) && hold.rotation?.length === 3 && hold.rotation.every(isPoint) && isTurn(hold.rotation)) {
            entry.hold = { position: hold.position, rotation: hold.rotation };
        }
    }
    return [...out.values()];
}

/** A file name Windows takes, from the mod's name. */
export const fileName = (name) => name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "").replace(/[. ]+$/, "").trim() || "MyGunMod";

export function crc32(bytes) {
    let crc = ~0;
    for (const b of bytes) {
        crc ^= b;
        for (let k = 0; k < 8; ++k) {
            crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
        }
    }
    return ~crc >>> 0;
}

/** A .zip of one uncompressed file. */
export function zipOne(path, bytes) {
    const name = new TextEncoder().encode(path);
    const common = (view, at) => {
        view.setUint16(at, 20, true); // the version it needs
        view.setUint16(at + 2, 0x800, true); // the name is UTF-8
        view.setUint16(at + 8, 0x21, true); // the date: 1980-01-01, so the same add-on is the same file
        view.setUint32(at + 10, crc32(bytes), true);
        view.setUint32(at + 14, bytes.length, true);
        view.setUint32(at + 18, bytes.length, true);
        view.setUint16(at + 22, name.length, true);
    };
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    common(local, 4);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    common(central, 6);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, 1, true);
    end.setUint16(10, 1, true);
    end.setUint32(12, 46 + name.length, true);
    end.setUint32(16, 30 + name.length + bytes.length, true);
    const parts = [new Uint8Array(local.buffer), name, bytes, new Uint8Array(central.buffer), name, new Uint8Array(end.buffer)];
    const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
    let at = 0;
    for (const part of parts) {
        out.set(part, at);
        at += part.length;
    }
    return out;
}