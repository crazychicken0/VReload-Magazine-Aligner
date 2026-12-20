import handData from "../data/frik-hand.json";
import vanilla from "../data/vanilla-magazines.json";
import { fileName, readToml, writeToml, zipOne } from "./addon.js";
import { readBa2 } from "./ba2.js";
import { HAND_MESH, palm } from "./hand.js";
import { findOpenEnd, mainShape, shapeKey } from "./magazine.js";
import { fromHold, multiply, toHold, withoutScale } from "./math.js";
import { readNif } from "./nif.js";
import { recall, store } from "./storage.js";
import { handWays, View } from "./view.js";

const $ = (id) => document.getElementById(id);
const isNif = (file) => /\.nif$/i.test(file.name);
const baseName = (path) => path.split("/").pop();

const meshes = []; // the meshes of the files opened: { name, read }
const addon = new Map(); // by lowercase shape name: { shape, end, sure, hold, matrix, shapes, main }, the last three once its mesh is open
const game = new Map(); // the game's own meshes, by path
const undos = [];
let current = null; // the magazine shown, one of the add-on's
let handShapes = null; // the game's hand mesh, once loaded
let target = null; // the .toml saved to, so the next save goes to the same one

function say(text, isError = false) {
    $("message").textContent = text;
    $("message").classList.toggle("error", isError);
}

/** An event handler whose errors are shown on the page. */
const guard =
    (work) =>
    async (...args) => {
        try {
            await work(...args);
        } catch (error) {
            console.error(error);
            say(error.message, true);
        }
    };

const bones = (pose) => handData.poses[pose].bones;

const view = new View($("view"), handWays(bones("open"), bones("grip")), palm(bones("grip")), onMoved, remember);

const drawHand = () => view.showHand(bones($("fingers").value), handShapes);

// ---- the magazine shown

function onMoved(change) {
    Object.assign(current, change);
    if (change.end) {
        current.sure = true;
        showEndNote();
    } else {
        showNumbers();
    }
}

function remember() {
    undos.push({ entry: current, matrix: current.matrix, end: current.end, sure: current.sure });
    undos.splice(0, undos.length - 100);
}

function undo() {
    const last = undos.pop();
    if (last) {
        const { entry, ...was } = last;
        Object.assign(entry, was);
        show(entry);
    }
}

function setMode(mode) {
    view.setMode(mode);
    for (const button of document.querySelectorAll("[data-mode]")) {
        button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
    }
}

function show(entry) {
    current = entry;
    $("empty").hidden = !!entry;
    $("step-hold").hidden = !entry;
    $("step-end").hidden = !entry;
    view.showMagazine(entry?.shapes, entry?.main);
    if (entry) {
        view.place(entry.matrix, entry.end);
        $("shape").replaceChildren(...entry.shapes.map((s, i) => new Option(shapeKey(s.name) || "(no name)", String(i), false, s === entry.main)));
        showEndNote();
        showNumbers();
    }
    listAddon();
}

function showEndNote() {
    $("end-note").textContent = current.sure ? "" : "This is the magazine's lowest point, a guess. If it's wrong, drag it with Open end (R).";
}

const ROWS = [
    { label: "To fingers", way: "fingers" },
    { label: "Off palm", way: "palm" },
    { label: "To thumb", way: "thumb" },
    { label: "Turn X", axis: "x" },
    { label: "Turn Y", axis: "y" },
    { label: "Turn Z", axis: "z" },
];

function showNumbers() {
    for (const { way, axis, input } of ROWS) {
        const digits = way ? 2 : 1;
        const value = way ? view.along(way) : view.turn(axis);
        input.value = (Math.round(value * 10 ** digits) / 10 ** digits).toFixed(digits);
    }
}

for (const row of ROWS) {
    const step = row.way ? 0.25 : 2;
    const line = document.createElement("div");
    line.className = "axis";
    const input = document.createElement("input");
    input.type = "number";
    input.step = "any";
    input.id = `to-${row.way ?? row.axis}`;
    input.addEventListener("change", () => {
        if (Number.isFinite(input.valueAsNumber)) {
            remember();
            row.way ? view.moveTo(row.way, input.valueAsNumber) : view.turnTo(row.axis, input.valueAsNumber);
        } else {
            showNumbers();
        }
    });
    row.input = input;
    const label = document.createElement("label");
    label.textContent = row.label;
    label.htmlFor = input.id;
    const [less, more] = [-step, step].map((by) => {
        const button = document.createElement("button");
        button.textContent = by < 0 ? "−" : "+";
        button.ariaLabel = `${row.label}, ${by < 0 ? "less" : "more"}`;
        button.addEventListener("click", () => {
            remember();
            row.way ? view.moveTo(row.way, view.along(row.way) + by) : view.turnBy(row.axis, by);
        });
        return button;
    });
    line.append(label, less, input, more);
    $("numbers").append(line);
}

// ---- the vanilla guns, whose reloads a modded gun borrows

const preset = () => vanilla.guns[$("preset").selectedIndex];

/** Where VReload puts a magazine in the hand by itself: its file's root where the vanilla magazine's is. */
const presetMatrix = (gun, main) => withoutScale(multiply(gun.rootInWrist, main.inRoot));

function guessPreset(name) {
    const text = name.toLowerCase();
    return Math.max(
        0,
        vanilla.guns.findIndex((gun) => gun.words.some((word) => text.includes(word))),
    );
}

async function drawGhost() {
    const gun = preset();
    const file = game.get(gun.mesh.toLowerCase());
    $("ghost-option").hidden = !file;
    const shapes = file ? readNif(await file.read()) : null;
    if (gun === preset()) {
        view.showGhost(shapes, shapes && mainShape(shapes), gun.rootInWrist);
    }
}

// ---- files

const isMagazineName = (name) => /mag|clip|drum|_cell|canister/i.test(baseName(name));

function listMeshes() {
    const query = $("search").value.trim().toLowerCase();
    const likely = meshes.filter((m) => isMagazineName(m.name));
    const shown = query ? meshes.filter((m) => m.name.toLowerCase().includes(query)) : likely.length ? likely : meshes;
    $("meshes").hidden = !meshes.length;
    $("mesh-list").replaceChildren(
        ...shown.slice(0, 500).map((mesh) => {
            const option = new Option(baseName(mesh.name), String(meshes.indexOf(mesh)));
            option.title = mesh.name;
            return option;
        }),
    );
    $("mesh-note").textContent =
        query || likely.length === meshes.length || !likely.length
            ? `${shown.length} of ${meshes.length} meshes`
            : `${likely.length} of ${meshes.length} meshes look like magazines; search to find any other. If some end in _1, those are the ones seen in VR.`;
}

async function openFiles(files) {
    let found = 0;
    let other = false;
    for (const { file, path } of files) {
        const name = path.replaceAll("\\", "/");
        if (/\.nif$/i.test(name)) {
            meshes.push({ name, read: async () => new Uint8Array(await file.arrayBuffer()) });
            ++found;
        } else if (/\.ba2$/i.test(name)) {
            const nifs = ((await readBa2(file)) ?? []).filter(isNif);
            if (nifs.some((f) => f.name.toLowerCase() === HAND_MESH)) {
                await openGame(nifs);
                other = true;
            } else {
                meshes.push(...nifs);
                found += nifs.length;
            }
        } else if (/\.toml$/i.test(name) && !/mods_config|vreload\.toml$/i.test(name)) {
            openAddon(await file.text(), name);
            other = true;
        }
    }
    const isFirstPerson = (mesh) => (/_1\.nif$/i.test(mesh.name) ? 0 : 1);
    meshes.sort((a, b) => isFirstPerson(a) - isFirstPerson(b) || a.name.localeCompare(b.name));
    listMeshes();
    if (found) {
        say(`${found} mesh${found === 1 ? "" : "es"} found`);
        const { options } = $("mesh-list");
        if (options.length === 1) {
            options[0].selected = true;
            await openMesh(meshes[Number(options[0].value)]);
        }
    } else if (files.length && !other) {
        say("There are no meshes in there: look for the mod's .nif files, or its .ba2 without “Textures” in the name", true);
    }
}

async function openGame(nifs) {
    const hand = nifs.find((f) => f.name.toLowerCase() === HAND_MESH);
    if (!hand) {
        throw new Error("That archive doesn't have the hand. Open Fallout4 - Meshes.ba2 from the game's Data folder");
    }
    for (const file of nifs) {
        game.set(file.name.toLowerCase(), file);
    }
    const bytes = await hand.read();
    handShapes = readNif(bytes);
    $("hand-note").hidden = true;
    drawHand();
    await drawGhost();
    say("The game's hand and magazines are loaded");
    await store("hand", bytes);
}

async function openMesh(mesh) {
    const shapes = readNif(await mesh.read());
    const main = mainShape(shapes);
    if (!main) {
        throw new Error(`${baseName(mesh.name)} has no shapes to show`);
    }
    $("preset").selectedIndex = guessPreset(mesh.name);
    choose(shapes, main);
    if (main.weights) {
        say("This magazine is a skinned mesh, which VReload can't show in the hand. Only its open end is saved.", true);
    } else {
        say(`${baseName(mesh.name)} opened`);
    }
    await drawGhost();
}

/** Shows a magazine of the mesh just opened: as the add-on has it already, else as VReload holds it by itself. */
function choose(shapes, main) {
    const shape = shapeKey(main.name);
    const key = shape.toLowerCase();
    if (!addon.has(key)) {
        const { point, sure } = findOpenEnd(shapes, main);
        addon.set(key, { shape, end: point, sure, hold: null });
    }
    const entry = addon.get(key);
    entry.shapes = shapes;
    entry.main = main;
    entry.matrix ??= entry.hold ? fromHold(entry.hold) : presetMatrix(preset(), main);
    show(entry);
}

function openAddon(text, name) {
    const read = readToml(text);
    for (const { shape, end, hold } of read) {
        const key = shape.toLowerCase();
        const known = addon.get(key);
        addon.set(key, { ...known, shape, end, sure: true, hold, matrix: hold ? fromHold(hold) : known?.matrix });
        if (known && known === current) {
            current = addon.get(key);
        }
    }
    $("addon-name").value = baseName(name).replace(/\.toml$/i, "");
    show(current);
    say(`${read.length} magazine${read.length === 1 ? "" : "s"} read from ${baseName(name)}. Open the mod's meshes to see them`);
}

// ---- the add-on

function listAddon() {
    $("step-save").hidden = !addon.size;
    $("magazines").replaceChildren(
        ...[...addon].map(([key, entry]) => {
            const item = document.createElement("li");
            const name = document.createElement(entry.shapes ? "button" : "span");
            name.textContent = entry.shape || "(no name)";
            if (entry.shapes) {
                name.setAttribute("aria-pressed", String(entry === current));
                name.addEventListener("click", () => show(entry));
            }
            const remove = document.createElement("button");
            remove.textContent = "Remove";
            remove.ariaLabel = `Remove ${entry.shape}`;
            remove.addEventListener("click", () => {
                addon.delete(key);
                show(entry === current ? ([...addon.values()].find((e) => e.shapes) ?? null) : current);
            });
            item.append(name, remove);
            return item;
        }),
    );
}

function addonText() {
    if (addon.has("")) {
        throw new Error("A magazine's shape has no name, so VReload can't find it. Name it in NifSkope first, or remove it from the list");
    }
    const magazines = [...addon.values()].map(({ shape, end, hold, matrix, main }) => ({ shape, end, hold: main?.weights ? null : matrix ? toHold(matrix) : hold }));
    return writeToml(magazines, $("addon-name").value);
}

function download(name, data, type) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([data], { type }));
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

function saveZip() {
    const name = fileName($("addon-name").value);
    const zip = zipOne(`F4SE/Plugins/VReload/Magazines/${name}.toml`, new TextEncoder().encode(addonText()));
    download(`${name} - VReload magazines.zip`, zip, "application/zip");
    say("Downloaded. Install it with your mod manager");
}

async function saveToml() {
    const text = addonText();
    const name = `${fileName($("addon-name").value)}.toml`;
    if (!window.showSaveFilePicker) {
        download(name, text, "text/plain");
        say(`${name} downloaded`);
        return;
    }
    if (target?.name !== name) {
        try {
            target = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: "VReload magazines", accept: { "text/plain": [".toml"] } }] });
        } catch (error) {
            if (error.name === "AbortError") {
                return; // closed without picking a file
            }
            throw error;
        }
    }
    const stream = await target.createWritable();
    await stream.write(text);
    await stream.close();
    say(`Saved to ${target.name}. Take a new magazine in the game to see it`);
}

// ---- the page

const fromInput = (input) => {
    const files = [...input.files].map((file) => ({ file, path: file.webkitRelativePath || file.name }));
    input.value = "";
    return files;
};

async function fromDrop(items) {
    const files = [];
    const visit = async (entry) => {
        if (entry.isFile) {
            files.push({ file: await new Promise((resolve, reject) => entry.file(resolve, reject)), path: entry.fullPath.slice(1) });
            return;
        }
        const reader = entry.createReader();
        for (;;) {
            // a folder gives its entries a hundred at a time
            const some = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
            if (!some.length) {
                return;
            }
            for (const child of some) {
                await visit(child);
            }
        }
    };
    // the items are gone after the first wait
    const entries = [...items].map((item) => item.webkitGetAsEntry?.()).filter(Boolean);
    for (const entry of entries) {
        await visit(entry);
    }
    return files;
}

const on = (id, event, handler) => $(id).addEventListener(event, guard(handler));

for (const gun of vanilla.guns) {
    $("preset").append(new Option(gun.name));
}
for (const [id, pose] of Object.entries(handData.poses)) {
    $("fingers").append(new Option(pose.name, id, false, id === "grip"));
}

on("open-files", "change", (e) => openFiles(fromInput(e.target)));
on("open-folder", "change", (e) => openFiles(fromInput(e.target)));
on("open-game", "change", async (e) => {
    const [picked] = fromInput(e.target);
    if (picked) {
        await openGame(((await readBa2(picked.file)) ?? []).filter(isNif));
    }
});
on("search", "input", listMeshes);
on("mesh-list", "change", (e) => openMesh(meshes[Number(e.target.value)]));
on("shape", "change", (e) => {
    const { shapes, main } = current;
    addon.delete(shapeKey(main.name).toLowerCase());
    choose(shapes, shapes[Number(e.target.value)]);
});
on("preset", "change", drawGhost);
on("start", "click", () => {
    remember();
    current.matrix = presetMatrix(preset(), current.main);
    view.place(current.matrix, current.end);
    showNumbers();
});
on("center", "click", () => {
    remember();
    view.center();
});
on("undo", "click", undo);
on("find-end", "click", () => {
    remember();
    const { point, sure } = findOpenEnd(current.shapes, current.main);
    Object.assign(current, { end: point, sure });
    view.place(current.matrix, current.end);
    showEndNote();
});
for (const button of document.querySelectorAll("[data-mode]")) {
    button.addEventListener("click", () => setMode(button.dataset.mode));
}
on("save-zip", "click", saveZip);
on("save-file", "click", saveToml);
on("fingers", "change", drawHand);
on("show-hand", "change", (e) => (view.hand.visible = e.target.checked));
on("show-ghost", "change", (e) => (view.ghost.visible = e.target.checked));
on("see-through", "change", (e) => view.setSeeThrough(e.target.checked));
on("face-palm", "click", () => view.look({ palm: 1 }));
on("face-back", "click", () => view.look({ palm: -1 }));
on("face-thumb", "click", () => view.look({ thumb: 1 }));

addEventListener("keydown", (e) => {
    if (e.key === "Control") {
        view.snap(true);
    }
    if (e.target.matches?.("input:not([type=checkbox]), select")) {
        return;
    }
    const key = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && key === "z") {
        e.preventDefault();
        undo();
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey && { w: 1, e: 1, r: 1 }[key]) {
        setMode({ w: "translate", e: "rotate", r: "end" }[key]);
    }
});
addEventListener("keyup", (e) => e.key === "Control" && view.snap(false));
addEventListener("blur", () => view.snap(false));

addEventListener("dragover", (e) => {
    e.preventDefault();
    $("drop").hidden = false;
});
addEventListener("dragleave", (e) => {
    if (!e.relatedTarget) {
        $("drop").hidden = true;
    }
});
addEventListener(
    "drop",
    guard(async (e) => {
        e.preventDefault();
        $("drop").hidden = true;
        await openFiles(await fromDrop(e.dataTransfer.items));
    }),
);

$("ghost-option").hidden = true;
drawHand();
recall("hand").then(
    guard((bytes) => {
        if (bytes && !handShapes) {
            handShapes = readNif(bytes);
            $("hand-why").textContent = "To compare with the vanilla magazines,";
            drawHand();
        }
    }),
);
