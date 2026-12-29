// Bundles the widget into one small script: dist/widget.js (served by the API at /widget.js).
// Usage: node build.mjs [--watch]
import { copyFile, mkdir } from "node:fs/promises";
import * as esbuild from "esbuild";

const watch = process.argv.includes("--watch");
await mkdir("dist", { recursive: true });
await copyFile("demo.html", "dist/demo.html");

const ctx = await esbuild.context({
  entryPoints: ["src/index.tsx"],
  outfile: "dist/widget.js",
  bundle: true,
  minify: !watch,
  sourcemap: watch ? "inline" : false,
  format: "iife",
  target: "es2020",
  jsx: "automatic",
  jsxImportSource: "preact",
  legalComments: "eof",
  logLevel: "info",
});

if (watch) {
  await ctx.watch();
} else {
  await ctx.rebuild();
  await ctx.dispose();
}
