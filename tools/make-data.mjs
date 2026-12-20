// Makes data/*.json from a recording of VReload's devbench state in the game (magazineInHand and leftFingers):
//   node tools/make-data.mjs capture.json "<Data>/Fallout4 - Meshes.ba2"
// The recording: { open, grip: leftFingers, held: [{ gun: <form ID>, mag: magazineInHand }] }
import { openAsBlob } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { readBa2 } from "../src/ba2.js";
import { shapeKey } from "../src/magazine.js";
import { fromHold, invert, multiply, withoutScale } from "../src/math.js";
import { readNif } from "../src/nif.js";

// form ID: name in the list, and what a modded gun's files have in their names when it probably reloads like it
const GUNS = {
    "00004822": ["10mm Pistol", ["10mm", "pistol", "glock", "1911", "beretta"]],
    "0015B043": ["Submachine Gun", ["smg", "submachine", "tgun", "thompson", "mp5", "mp40", "uzi"]],
    "0014831C": ["Combat Shotgun", ["shotgun", "saiga", "combatrifle"]],
    "0004F46A": ["Hunting Rifle", ["hunting", "308", "sniper", "remington"]],
    "000DC8E7": ["Deliverer", ["covert", "deliverer", "walther"]],
    "0000463F": ["Assault Rifle", ["machinegun", "mgmag", "assault", "ar15", "m4a1", "rifle"]],
    "00024F55": ["Pipe Gun", ["pipe", "handmade"]],
};

const [, , capturePath, archive] = process.argv;
const capture = JSON.parse((await readFile(capturePath, "utf8")).replace(/^\ufeff/, ""));
const files = await readBa2(await openAsBlob(archive));
const magazines = files.filter((f) => /weapons.*mag[^/]*_1\.nif$/i.test(f.name));

const round = (m) => m.map((v) => Number(v.toFixed(5)) + 0);
const pose = (name, fingers) => ({ name, bones: Object.fromEntries(Object.entries(fingers).map(([bone, place]) => [bone, round(fromHold(place))])) });
const write = (name, data) => writeFile(`data/${name}.json`, `${JSON.stringify(data, null, 1).replace(/\n\s+(-?\d[^\n]*|\])(?=\n)/g, " $1")}\n`);

const hand = { poses: { open: pose("Open", capture.open), grip: pose("Gripping", capture.grip) } };
await write("frik-hand", hand);

const guns = [];
for (const { gun, mag } of capture.held) {
    const [name, words] = GUNS[gun] ?? [];
    if (!name || !mag) {
        console.log(`${name ?? gun}: no magazine in hand, left out`);
        continue;
    }
    // the file with the shape that was in hand
    for (const file of magazines) {
        let shapes = [];
        try {
            shapes = readNif(await file.read());
        } catch {
            continue;
        }
        const shape = shapes.find((s) => shapeKey(s.name).toLowerCase() === mag.shape.toLowerCase());
        if (shape) {
            guns.push({ name, mesh: file.name, words, rootInWrist: round(multiply(fromHold(mag), invert(withoutScale(shape.inRoot)))) });
            console.log(`${name}: ${mag.shape} in ${file.name}`);
            break;
        }
    }
}
await write("vanilla-magazines", { guns });
console.log(`${guns.length} guns, ${Object.keys(hand.poses.open.bones).length} finger bones`);
