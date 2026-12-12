// P3 §4.5 evidence: a small, dependency-free mutation analysis (Gabriel Aguilar-Vega).
//
// For every relational / logical operator in the core logic modules below, make ONE mutant
// (=== <-> !==, >= -> >, <= -> <, > -> >=, < -> <=, && <-> ||, true <-> false), run that
// package's unit tests, and count the mutant as "killed" if any test fails.
//
// It works on a throwaway copy of the repository in the OS temp folder, so your working tree
// is never modified. Run from backend/:   npm run mutation
// Takes about 10 minutes (the backend suite reruns once per backend mutant).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const work = fs.mkdtempSync(path.join(os.tmpdir(), "cooket-mutation-"));

// Copy the repo without .git and node_modules, then link node_modules back in.
fs.cpSync(repo, work, {
  recursive: true,
  filter: (src) => !/(^|[\\/])(\.git|node_modules)([\\/]|$)/.test(path.relative(repo, src)),
});
for (const pkg of ["backend", "frontend"]) {
  const modules = path.join(repo, pkg, "node_modules");
  if (fs.existsSync(modules)) fs.symlinkSync(modules, path.join(work, pkg, "node_modules"), "junction");
}

const TARGETS = [
  ["backend/scraper/score.js", "backend"],
  ["backend/scraper/normalize.js", "backend"],
  ["backend/db/recipeStore.js", "backend"],
  ["frontend/src/measurements.ts", "frontend"],
  ["frontend/src/favoriteBackup.ts", "frontend"],
];
const SWAPS = {
  "===": "!==", "!==": "===", ">=": ">", "<=": "<", " > ": " >= ", " < ": " <= ",
  "&&": "||", "||": "&&", true: "false", false: "true",
};
const OPERATOR = /===|!==|>=|<=| > | < |&&|\|\||\btrue\b|\bfalse\b/g;
const TEST = {
  backend: ["node", ["--test", "test/**/*.test.js"]],
  frontend: ["node", ["--experimental-strip-types", "--test", "test/favoriteBackup.test.mjs", "test/measurements.test.mjs"]],
};

let allKilled = 0;
let allTotal = 0;
for (const [rel, pkg] of TARGETS) {
  const file = path.join(work, rel);
  const original = fs.readFileSync(file, "utf8");
  const lines = original.split("\n");
  let killed = 0;
  let total = 0;
  const survivors = [];

  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("import")) return;
    for (const match of line.matchAll(OPERATOR)) {
      const mutated = line.slice(0, match.index) + SWAPS[match[0]] + line.slice(match.index + match[0].length);
      fs.writeFileSync(file, [...lines.slice(0, index), mutated, ...lines.slice(index + 1)].join("\n"));
      const [cmd, args] = TEST[pkg];
      const run = spawnSync(cmd, args, { cwd: path.join(work, pkg), timeout: 120_000, encoding: "utf8" });
      total += 1;
      if (run.status !== 0) killed += 1;
      else survivors.push(`${rel}:${index + 1}:${match.index + 1}  ${match[0].trim()} -> ${SWAPS[match[0]].trim()}  | ${trimmed.slice(0, 100)}`);
    }
  });
  fs.writeFileSync(file, original);

  allKilled += killed;
  allTotal += total;
  console.log(`${rel}: ${killed}/${total} mutants killed`);
  for (const s of survivors) console.log(`  SURVIVED ${s}`);
}

console.log(`\nMutation score: ${allKilled}/${allTotal} = ${((100 * allKilled) / allTotal).toFixed(1)}%`);
fs.rmSync(work, { recursive: true, force: true });
