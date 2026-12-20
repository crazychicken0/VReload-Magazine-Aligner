import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { fileName, readToml, writeToml, zipOne } from "../src/addon.js";
import { readBa2 } from "../src/ba2.js";
import { poseHand, simpleHand } from "../src/hand.js";
import { findOpenEnd, mainShape, shapeKey } from "../src/magazine.js";
import { compose, fromHold, identity, invert, isTurn, multiply, toHold, transform } from "../src/math.js";
import { half, readNif } from "../src/nif.js";
import { handWays } from "../src/view.js";
import { makeBa2, makeNif } from "./helpers.js";

const read = (name) => JSON.parse(readFileSync(new URL(`../data/${name}`, import.meta.url), "utf8"));
const near = (a, b, by = 1e-4) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < by, `${a} is not ${b}`));
// a quarter turn about z: x goes to y
const QUARTER = [0, -1, 0, 1, 0, 0, 0, 0, 1];
const BOX = [
    [-1, -2, -6],
    [1, 2, -6],
    [1, 2, 6],
    [-1, -2, 6],
];

test("a matrix and its inverse cancel, with a scale", () => {
    const m = compose(QUARTER, [3, -4, 5], 2);
    near(multiply(m, invert(m)), identity());
    near(transform(m, [1, 0, 0]), [3, -2, 5]);
});

test("a hold's rows are where the shape's axes point in the wrist's space", () => {
    const hold = toHold(compose(QUARTER, [1, 2, 3]));
    near(hold.position, [1, 2, 3]);
    near(hold.rotation[0], [0, 1, 0]);
    near(fromHold(hold), compose(QUARTER, [1, 2, 3]));
});

test("only a turn is one: not a mirror, not a stretch", () => {
    assert.ok(isTurn([[1, 0, 0], [0, 1, 0], [0, 0, 1]])); // prettier-ignore
    assert.ok(!isTurn([[1, 0, 0], [0, 1, 0], [0, 0, -1]])); // prettier-ignore
    assert.ok(!isTurn([[2, 0, 0], [0, 1, 0], [0, 0, 1]])); // prettier-ignore
});

test("half-precision numbers", () => {
    assert.equal(half(0x3c00), 1);
    assert.equal(half(0xc500), -5);
    assert.equal(half(0), 0);
    assert.equal(half(0x0001), 2 ** -24);
});

for (const options of [{}, { half: true }, { bs: 139 }]) {
    test(`a mesh's shapes, with their places (${JSON.stringify(options)})`, () => {
        const bytes = makeNif({ name: "Mag", t: [1, 0, 0] }, [{ name: "MyMag:0", positions: BOX, t: [0, 5, 0], r: QUARTER }], options);
        const [shape] = readNif(bytes);
        assert.equal(shape.name, "MyMag:0");
        assert.equal(shapeKey(shape.name), "MyMag");
        near([...shape.positions], BOX.flat());
        assert.deepEqual([...shape.indices], [0, 1, 2, 0, 2, 3]);
        near(transform(shape.inRoot, [1, 0, 0]), [1, 6, 0]);
    });
}

test("a file that isn't a mesh, or is another game's, says so", () => {
    assert.throws(() => readNif(new Uint8Array(200)), /not a \.nif/);
    assert.throws(() => readNif(makeNif({ name: "a" }, [], { bs: 100 })), /another game/);
});

test("the main shape and its open end: away from the rounds", () => {
    const rounds = BOX.map(([x, y, z]) => [x * 0.5, y * 0.5, 7 + z * 0.1]);
    const shapes = readNif(
        makeNif({ name: "Mag" }, [
            { name: "Bullet:0", positions: rounds },
            { name: "MyMag:0", positions: BOX },
        ]),
    );
    const main = mainShape(shapes);
    assert.equal(main.name, "MyMag:0");
    const end = findOpenEnd(shapes, main);
    assert.ok(end.sure);
    near(end.point, [0, 0, -6], 0.5);
});

test("without rounds, the open end is the lowest, through the shape's own turn", () => {
    // the shape's x points up in the file
    const [shape] = readNif(makeNif({ name: "Mag" }, [{ name: "M:0", positions: BOX.map(([x, y, z]) => [z, y, -x]), r: [0, 0, -1, 0, 1, 0, 1, 0, 0] }]));
    const end = findOpenEnd([shape], shape);
    assert.ok(!end.sure);
    near(end.point, [-6, 0, 0], 0.01);
});

for (const version of [1, 8]) {
    test(`files out of an archive, packed or not (version ${version})`, async () => {
        const data = Buffer.from("some mesh ".repeat(50));
        const files = await readBa2(makeBa2([{ name: "Meshes\\A_1.nif", data, packed: true }, { name: "Meshes\\B.nif", data: Buffer.from("b") }], { version })); // prettier-ignore
        assert.deepEqual(files.map((f) => f.name), ["Meshes/A_1.nif", "Meshes/B.nif"]); // prettier-ignore
        assert.deepEqual(Buffer.from(await files[0].read()), data);
        assert.equal(Buffer.from(await files[1].read()).toString(), "b");
    });
}

test("a texture archive has no meshes, and other files are refused", async () => {
    assert.equal(await readBa2(makeBa2([], { kind: "DX10" })), null);
    await assert.rejects(readBa2(new Blob(["hello"])), /not a Fallout 4/);
});

const MAGAZINES = [
    { shape: "My Mag", end: [0.1, -0.00001, -6.25], hold: toHold(compose(QUARTER, [8.3, -5.8, 2.9])) },
    { shape: "Other", end: [1, 2, 3], hold: null },
];

test("an add-on reads back as it was written", () => {
    const text = writeToml(MAGAZINES, "My\nMod");
    assert.match(text, /^# My Mod: /);
    assert.match(text, /^"My Mag" = \[0\.100, 0\.000, -6\.250\]$/m);
    const back = readToml(text);
    assert.deepEqual(back.map((m) => m.shape), ["My Mag", "Other"]); // prettier-ignore
    near(back[0].hold.position, MAGAZINES[0].hold.position);
    near(back[0].hold.rotation.flat(), MAGAZINES[0].hold.rotation.flat());
    assert.equal(back[1].hold, null);
});

test("an add-on's name makes a file name", () => {
    assert.equal(fileName('My: "Gun" 1.0.'), "My Gun 1.0");
    assert.equal(fileName("../.."), "MyGunMod");
});

test("the .zip opens with another program", () => {
    const folder = mkdtempSync(join(tmpdir(), "aligner-"));
    const zip = join(folder, "a.zip");
    writeFileSync(zip, zipOne("F4SE/Plugins/VReload/Magazines/My Mod é.toml", new TextEncoder().encode("hello")));
    const script = "import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; n=z.namelist()[0]; print(ascii(n), z.read(n).decode())";
    const out = execFileSync(process.platform === "win32" ? "python" : "python3", ["-c", script, zip], { encoding: "utf8" });
    assert.equal(out.trim(), "'F4SE/Plugins/VReload/Magazines/My Mod \\xe9.toml' hello");
});

test("the recorded hand has every finger, as turns", () => {
    const { poses } = read("frik-hand.json");
    assert.ok(poses.open && poses.grip);
    for (const { bones } of Object.values(poses)) {
        assert.equal(Object.keys(bones).length, 15);
        Object.values(bones).forEach((m) => assert.ok(isTurn(toHold(m).rotation)));
        assert.ok(simpleHand(bones).flat(2).every(Number.isFinite));
    }
});

test("the vanilla magazines are in the hand's reach", () => {
    for (const gun of read("vanilla-magazines.json").guns) {
        assert.ok(isTurn(toHold(gun.rootInWrist).rotation), gun.name);
        assert.ok(Math.hypot(...toHold(gun.rootInWrist).position) < 25, gun.name);
    }
});

test("a vanilla magazine is on the palm's side, toward the fingers", () => {
    const { poses } = read("frik-hand.json");
    const { palm, fingers } = handWays(poses.open.bones, poses.grip.bones);
    const { rootInWrist: m } = read("vanilla-magazines.json").guns.find((gun) => gun.name === "10mm Pistol");
    for (const way of [palm, fingers]) {
        assert.ok(way.x * m[3] + way.y * m[7] + way.z * m[11] > 2);
    }
});

test("a skin follows its bones, and only the left hand is kept", () => {
    const skin = [
        { name: "LArm_Hand", skinToBone: identity(), inRoot: identity() },
        { name: "LArm_Finger11", skinToBone: identity(), inRoot: identity() },
        { name: "RArm_Hand", skinToBone: identity(), inRoot: identity() },
    ];
    const shape = {
        skin,
        positions: new Float32Array([1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0]),
        weights: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 0.5, 0.5, 0, 0, 1, 0, 0, 0]),
        bones: new Uint8Array([0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 2, 0, 0, 0]),
        indices: new Uint16Array([0, 1, 2, 1, 2, 3]),
    };
    const { positions, indices } = poseHand([shape], { LArm_Finger11: compose([1, 0, 0, 0, 1, 0, 0, 0, 1], [0, 4, 0]) });
    near([...positions.slice(0, 9)], [1, 0, 0, 1, 4, 0, 1, 2, 0]);
    assert.deepEqual([...indices], [0, 1, 2]);
});
