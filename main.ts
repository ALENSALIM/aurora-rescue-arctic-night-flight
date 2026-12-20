// Aurora Rescue — Arctic Night Flight: entry hand-in program (Node 22).
// Copies game/ and screenshots/ beside this file into the output directory
// (/output in the grader, MAKEFUN_OUTPUT_DIR elsewhere) and writes the
// dossier the judge reads, using the kit's vendored buildDossier unchanged.
// Deterministic: two runs write byte-identical output, and the output
// folder itself is never deleted — only the files inside it are refreshed.

import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
for (const part of ['game', 'screenshots']) {
  const dest = join(out, part);
  if (existsSync(dest)) rmSync(dest, { recursive: true, force: true });
  cpSync(join(here, part), dest, { recursive: true });
}

// The scorer's caps for this bounty: dossier text, screenshot count/size,
// and the game tree's file/byte/path limits.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
console.log('Aurora Rescue handed in: game/, screenshots/ and dossier.json written.');
