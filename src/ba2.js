// Reads Fallout 4's general .ba2 archives a piece at a time, so a 1.5 GB one doesn't have to fit in memory.

async function bytes(blob, from, length) {
    return new DataView(await blob.slice(from, from + length).arrayBuffer());
}

export async function inflate(data) {
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The archive's files: [{ name, read() }], name with forward slashes; null for a texture archive. */
export async function readBa2(blob) {
    const header = await bytes(blob, 0, 24);
    const tag = (at) => String.fromCharCode(...new Uint8Array(header.buffer, at, 4));
    if (header.byteLength < 24 || tag(0) !== "BTDX") {
        throw new Error("not a Fallout 4 .ba2 archive");
    }
    if (tag(8) !== "GNRL") {
        return null;
    }
    const version = header.getUint32(4, true);
    if (![1, 7, 8].includes(version)) {
        throw new Error(`a .ba2 of version ${version}, which isn't Fallout 4's`);
    }
    const count = header.getUint32(12, true);
    const namesAt = Number(header.getBigUint64(16, true));
    const records = await bytes(blob, 24, count * 36);
    const names = await bytes(blob, namesAt, blob.size - namesAt);
    const decoder = new TextDecoder("windows-1252");
    const files = [];
    let at = 0;
    for (let i = 0; i < count; ++i) {
        const length = names.getUint16(at, true);
        const name = decoder.decode(new Uint8Array(names.buffer, at + 2, length)).replaceAll("\\", "/");
        at += 2 + length;
        const offset = Number(records.getBigUint64(i * 36 + 16, true));
        const packed = records.getUint32(i * 36 + 24, true);
        const size = records.getUint32(i * 36 + 28, true);
        files.push({
            name,
            read: async () => {
                const data = new Uint8Array(await blob.slice(offset, offset + (packed || size)).arrayBuffer());
                return packed ? inflate(data) : data;
            },
        });
    }
    return files;
}