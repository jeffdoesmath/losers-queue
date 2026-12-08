#!/usr/bin/env node
// Reruns every scenario in examples/ and writes one report file per folder, results/<folder>.json, then the
// EOMM detection test (scripts/caught.js) to results/caught.json. Every number the README and docs/findings.md
// quote comes from these files.
//
//   npm run numbers                  # everything
//   npm run numbers -- resets eomm   # only these folders ("caught" for the detection test)

import { readdirSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";

const only = process.argv.slice(2);
const wanted = (name) => only.length === 0 || only.includes(name);
const node = (args) => execFileSync(process.execPath, args, { stdio: "inherit" });

const folders = readdirSync("examples").filter((d) => statSync(`examples/${d}`).isDirectory()).sort();
for (const folder of folders) {
  if (!wanted(folder)) continue;
  const files = readdirSync(`examples/${folder}`).filter((f) => f.endsWith(".json")).sort().map((f) => `examples/${folder}/${f}`);
  node(["scripts/run.js", ...files, "--out", `results/${folder}.json`]);
}
if (wanted("caught")) {
  node(["scripts/caught.js",
    "examples/eomm/fair.json", "examples/eomm/eomm.json",
    "examples/eomm/fair-wider.json", "examples/eomm/eomm-wider.json",
    "--out", "results/caught.json"]);
}
