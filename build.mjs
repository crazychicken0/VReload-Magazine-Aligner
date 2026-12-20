// Bundles index.html, the styles, the scripts and three.js into one HTML file that opens with a double click.
import { build } from "esbuild";
import { readFile, writeFile } from "node:fs/promises";

const { outputFiles } = await build({
    entryPoints: ["src/app.js"],
    bundle: true,
    minify: true,
    write: false,
    format: "iife",
    target: "es2022",
    charset: "utf8",
    legalComments: "inline",
    loader: { ".json": "json" },
});
const script = outputFiles[0].text.replaceAll("</script", "<\\/script");
const page = await readFile("src/index.html", "utf8");
const css = await readFile("src/style.css", "utf8");
const notices = await Promise.all(
    ["three", "smol-toml"].map(async (name) => `${name}\n\n${(await readFile(`node_modules/${name}/LICENSE`, "utf8")).trim()}`),
);
const license = `<!--
VReload Magazine Aligner, GPL-3.0-or-later: https://github.com/crazychicken0/VReload-Magazine-Aligner
It contains:

${notices.join("\n\n\n").replaceAll("--", "- -")}
-->
`;
// replacements as functions: the code has "$&" and the like in it
const out = page.replace("/*STYLE*/", () => css).replace("/*SCRIPT*/", () => script).replace(/(<!doctype html>\s*)/i, (doctype) => doctype + license);
await writeFile("VReload-Magazine-Aligner.html", out);
console.log(`VReload-Magazine-Aligner.html: ${Math.round(out.length / 1024)} KB`);