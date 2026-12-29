#!/usr/bin/env node
// Fails if a dependency's license would restrict people who reuse this MIT project: copyleft
// (GPL, AGPL, LGPL) or "source available" licenses. Reads package-lock.json, so it covers the
// packages for every operating system, not only the one it runs on. Usage: npm run licenses
import { readFileSync } from "node:fs";

// File-level licenses (MPL-2.0, EPL-2.0) are allowed: they only cover changes to those packages'
// own files, and this project uses them unmodified.
const DENY = /\b(A?GPL|LGPL|SSPL|BUSL|Business Source|Commons Clause|RSAL|Elastic|CC-BY-NC|CC-BY-SA)\b/i;

// Reviewed by hand. Each needs a reason a reviewer can check.
const REVIEWED = [
  [/^@img\/sharp-/, "LGPL-3.0 image library, optional and loaded separately by Next.js"],
  [/^(busboy|streamsearch)$/, "MIT, declared in the older package.json format that the lockfile leaves out"],
];

const { packages } = JSON.parse(readFileSync("package-lock.json", "utf8"));
const problems = [];
let checked = 0;
for (const [path, info] of Object.entries(packages)) {
  if (!path.includes("node_modules/") || info.link) continue;
  checked++;
  const name = path.split("node_modules/").at(-1);
  if (REVIEWED.some(([pattern]) => pattern.test(name))) continue;
  // "MIT OR GPL" is fine: the permissive option is the one used.
  const options = String(info.license ?? "").replace(/[()]/g, "").split(/\s+OR\s+/i);
  if (!info.license || options.every((o) => DENY.test(o))) problems.push(`${name}@${info.version}: ${info.license ?? "no license declared"}`);
}

console.log(`Checked ${checked} packages.`);
if (problems.length) {
  console.error(`\nNeeds a look:\n  ${problems.join("\n  ")}\n\nReplace the package, or add it to REVIEWED with a reason.`);
  process.exit(1);
}
console.log("No restricted licenses.");
