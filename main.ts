// Dawnline Lake — a quiet little offline fishing game.
//
// You cast at first light, watch the bobber, and reel in whatever the
// lake feels like giving you. Everything runs from plain static files:
// the playable game sits in game/ next to this script, and a handful of
// preview shots sit in screenshots/.
//
// This program is the packaging step. It copies those two folders into
// an output directory and then asks the vendor helper to assemble a
// dossier.json describing the bundle, subject to the size caps below.
//
// Where the output goes:
//   - MAKEFUN_OUTPUT_DIR, when that environment variable is set
//   - /output otherwise
//
// To try it on your own machine, from this folder:
//
//   mkdir -p out
//   MAKEFUN_OUTPUT_DIR=out node main.ts
//
// That leaves out/game, out/screenshots, and out/dossier.json behind
// for inspection. Paths are resolved relative to this file, so the
// command works no matter which directory you launch it from.

import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { buildDossier, DossierError } from "./vendor/makefun-game.ts";
import type { DossierCaps } from "./vendor/makefun-game.ts";

// Anchor every source path to this script's own folder rather than
// wherever the shell happens to be standing.
const entryRoot = dirname(fileURLToPath(import.meta.url));

const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

// The output folder may already exist and may hold other things;
// create it when missing, but never wipe it out wholesale.
mkdirSync(outputDir, { recursive: true });

// The game itself: copy the whole tree across as-is.
cpSync(join(entryRoot, "game"), join(outputDir, "game"), {
  recursive: true,
});

// Preview shots are optional on the source side, but the destination
// folder should always be present in the finished bundle.
const shotsFrom = join(entryRoot, "screenshots");
const shotsTo = join(outputDir, "screenshots");
mkdirSync(shotsTo, { recursive: true });
if (existsSync(shotsFrom)) {
  cpSync(shotsFrom, shotsTo, { recursive: true });
}

// Size budget the dossier builder enforces while it catalogues the
// copied files.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  const dossier = buildDossier(outputDir, caps);
  writeFileSync(join(outputDir, "dossier.json"), dossier);
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`Dawnline Lake: dossier build failed: ${err.message}`);
    process.exit(1);
  }
  throw err;
}

console.log(`Dawnline Lake bundle ready in ${outputDir}`);
