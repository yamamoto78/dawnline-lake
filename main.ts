// Dawnline Lake is a quiet, offline fishing game about casting at first
// light, reading the water, and filling a small catch journal. This entry
// program is the packing step: it stages the playable game folder and its
// screenshots into an output folder, then asks the bundled dossier builder
// to summarize that staged material into dossier.json for judging.
// To try it on a workstation, stand in this folder and run:
//   MAKEFUN_OUTPUT_DIR=out node main.ts
// The staged copy and dossier then appear under ./out instead of /output.

import * as fileSystem from 'node:fs';
import * as pathTools from 'node:path';
import * as urlTools from 'node:url';
import * as dossierKit from './vendor/makefun-game.ts';

// Anchor every bundled asset to this file's folder, so the program behaves
// the same no matter which directory the shell happens to be sitting in.
const entryFolder = pathTools.dirname(urlTools.fileURLToPath(import.meta.url));
const gameSourceFolder = pathTools.join(entryFolder, 'game');
const shotsSourceFolder = pathTools.join(entryFolder, 'screenshots');

// The grader hands us a destination through the environment; local runs may
// point it somewhere friendlier, and the bare default is the root output.
const requestedOutput = process.env.MAKEFUN_OUTPUT_DIR;
const outputFolder = pathTools.resolve(requestedOutput ?? '/output');
const stagedGameFolder = pathTools.join(outputFolder, 'game');
const stagedShotsFolder = pathTools.join(outputFolder, 'screenshots');
const dossierFile = pathTools.join(outputFolder, 'dossier.json');

// Size and count ceilings the dossier builder must respect for this entry.
const dawnlineCaps: dossierKit.DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function mirrorFolderContents(sourceFolder: string, targetFolder: string): void {
  fileSystem.cpSync(sourceFolder, targetFolder, { recursive: true });
}

function stageDawnlineSubmission(): void {
  // Prepare the destination tree without ever removing the output root.
  fileSystem.mkdirSync(outputFolder, { recursive: true });
  mirrorFolderContents(gameSourceFolder, stagedGameFolder);
  fileSystem.mkdirSync(stagedShotsFolder, { recursive: true });
  if (fileSystem.existsSync(shotsSourceFolder)) {
    mirrorFolderContents(shotsSourceFolder, stagedShotsFolder);
  }

  // The builder returns ready-to-store bytes; persist them untouched so the
  // dossier on disk is byte-for-byte what the builder produced.
  const dossierBytes = dossierKit.buildDossier(outputFolder, dawnlineCaps);
  fileSystem.writeFileSync(dossierFile, dossierBytes);
}

try {
  stageDawnlineSubmission();
} catch (stagingProblem) {
  if (stagingProblem instanceof dossierKit.DossierError) {
    console.error(`Dawnline Lake dossier could not be built: ${stagingProblem.message}`);
    process.exit(1);
  }
  throw stagingProblem;
}

console.log(`Dawnline Lake staged and dossier written to ${dossierFile}`);
