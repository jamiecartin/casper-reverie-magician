// Builds the demo into one self-contained page: dist/index.html. It can be hosted anywhere static
// (GitHub Pages) or opened straight from disk. Usage: node build.mjs
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const { outputFiles } = await esbuild.build({
  entryPoints: ["src/main.tsx"],
  bundle: true,
  minify: true,
  write: false,
  format: "iife",
  target: "es2020",
  jsx: "automatic",
  jsxImportSource: "preact",
  legalComments: "eof",
  // The widget talks to a server over Socket.IO. Here it gets an in-page stand-in instead.
  alias: { "socket.io-client": fileURLToPath(new URL("src/socket.ts", import.meta.url)) },
});

const page = await readFile("index.html", "utf8");
const css = await readFile("src/page.css", "utf8");
const script = outputFiles[0].text.replaceAll("</script", "<\\/script");
await mkdir("dist", { recursive: true });
await writeFile("dist/index.html", page.replace("/* page.css */", () => css).replace("/* main.js */", () => script));
console.log(`dist/index.html  ${Math.round(outputFiles[0].contents.length / 1024)} KB`);
