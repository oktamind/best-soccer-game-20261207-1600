// Kickoff Kings — hand-in program for the make.fun "best soccer game" bounty.
//
// The game itself is plain static files under game/ (index.html plus ES modules,
// no libraries, no network requests). This program stages that folder and the
// screenshots/ folder into the grader's output directory and asks the vendored
// make.fun library to write the dossier.json the judge reads.
//
// Run it locally with:
//   MAKEFUN_OUTPUT_DIR=out node main.ts
// (Outside the grader's container MAKEFUN_OUTPUT_DIR stands in for /output.)

import { closeSync, cpSync, existsSync, lstatSync, mkdirSync, openSync, readSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES, DossierError, INDEX_HTML_MAX_BYTES, buildDossier, type DossierCaps } from "./vendor/makefun-game.ts";

// Where this file lives, and where the staged entry goes.
const repoRoot = fileURLToPath(new URL(".", import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

// The scorer's caps for this bounty (see the kit's reference/gate.json). Only
// text_max_bytes shapes the dossier's own bytes; the rest refuse an entry the
// scorer would refuse anyway: too many screenshots, a screenshot too large, too
// many game files, game files too large in total, or a game path too long.
const dossierCaps: DossierCaps = {
  text_max_bytes: 163_840,
  screenshots: { max: 4, max_bytes: 262_144 },
  game_max_files: 993,
  game_max_bytes: 50_331_648,
  game_path_max_bytes: 1_000,
};

stageEntry();
writeDossier();

// Copy game/ and screenshots/ beside this file into the output directory.
function stageEntry(): void {
  mkdirSync(outputDir, { recursive: true });
  cpSync(join(repoRoot, "game"), join(outputDir, "game"), { recursive: true });
  mkdirSync(join(outputDir, "screenshots"), { recursive: true });
  const shots = join(repoRoot, "screenshots");
  if (existsSync(shots)) cpSync(shots, join(outputDir, "screenshots"), { recursive: true });
}

// Build the dossier. On a refusal, print every problem this entry has and exit 1.
function writeDossier(): void {
  try {
    writeFileSync(join(outputDir, "dossier.json"), buildDossier(outputDir, dossierCaps));
  } catch (error) {
    if (!(error instanceof DossierError)) throw error;
    console.error(refusalReport(error));
    process.exitCode = 1;
  }
}

// What this program prints when buildDossier refuses: every problem found by
// the walk below, one per line, then buildDossier's own first refusal. The
// library stops at the first problem it meets, so this walk re-checks the same
// caps itself to list them all at once.
function refusalReport(cause: Error): string {
  const problems = findProblems();
  if (problems.length === 0) return `hand-in failed: no dossier.json written: ${cause.message}`;
  const noun = problems.length === 1 ? "problem" : "problems";
  return [
    `hand-in failed: no dossier.json written, buildDossier refuses the entry (${problems.length} ${noun}):`,
    ...problems.map((line) => `  ${line}`),
    `(buildDossier stopped at the first problem it met: ${cause.message})`,
  ].join("\n");
}

// Walk the staged entry and list every cap or rule it breaks. Mirrors what
// buildDossier enforces, so a refused entry prints all of its problems at once
// instead of one per run. Reads only directory listings and each screenshot's
// first 8 bytes.
function findProblems(): string[] {
  const problems: string[] = [];
  const fmt = (value: number): string => value.toLocaleString("en-US");
  const isDir = (path: string): boolean => {
    try {
      return lstatSync(path).isDirectory();
    } catch {
      return false;
    }
  };

  // game/: count every entry, sum the files' bytes, and flag over-long paths.
  const gameDir = join(outputDir, "game");
  if (!isDir(gameDir)) {
    problems.push("game/ is missing or not a directory (it holds the static files, index.html at its root)");
  } else {
    const files: Array<{ rel: string; bytes: number }> = [];
    const topCounts = new Map<string, number>();
    let entries = 0;
    const longPaths: string[] = [];
    const stack: string[] = [""];
    while (stack.length > 0) {
      const rel = stack.pop() as string;
      let listing: ReturnType<typeof readdirSync>;
      try {
        listing = readdirSync(rel === "" ? gameDir : join(gameDir, rel), { withFileTypes: true });
      } catch {
        problems.push(`game/${rel === "" ? "" : `${rel}/`} cannot be read`);
        continue;
      }
      for (const entry of listing) {
        const relPath = rel === "" ? entry.name : `${rel}/${entry.name}`;
        if (Buffer.byteLength(relPath) > dossierCaps.game_path_max_bytes) {
          longPaths.push(`game/${relPath} is a path of ${fmt(Buffer.byteLength(relPath))} bytes (max ${fmt(dossierCaps.game_path_max_bytes)})`);
        }
        entries += 1;
        topCounts.set(relPath.split("/")[0] as string, (topCounts.get(relPath.split("/")[0] as string) ?? 0) + 1);
        const full = join(gameDir, relPath);
        if (entry.isDirectory()) stack.push(relPath);
        else if (entry.isFile()) files.push({ rel: relPath, bytes: lstatSync(full).size });
        else problems.push(`game/${relPath} is a link or special file (game/ holds plain files and directories only)`);
      }
    }
    for (const line of longPaths.slice(0, 5)) problems.push(`cap: ${line}`);
    if (longPaths.length > 5) problems.push(`cap: ... and ${fmt(longPaths.length - 5)} more paths under game/ over ${fmt(dossierCaps.game_path_max_bytes)} bytes`);
    if (entries > dossierCaps.game_max_files) {
      const biggest = [...topCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([top, count]) => `game/${top}/ (${fmt(count)})`);
      problems.push(`cap: game/ has ${fmt(entries)} files and directories (max ${fmt(dossierCaps.game_max_files)})${biggest.length > 0 ? `; the most in ${biggest.join(", ")}` : ""}`);
    }
    const totalBytes = files.reduce((sum, file) => sum + file.bytes, 0);
    if (totalBytes > dossierCaps.game_max_bytes) {
      const largest = [...files].sort((a, b) => b.bytes - a.bytes).slice(0, 3).map((file) => `game/${file.rel} (${fmt(file.bytes)} bytes)`);
      problems.push(`cap: game/'s files come to ${fmt(totalBytes)} bytes (max ${fmt(dossierCaps.game_max_bytes)}); the largest: ${largest.join(", ")}`);
    }
    const index = files.find((file) => file.rel === "index.html");
    if (index === undefined) problems.push("game/index.html is missing (the page a browser opens, at game/'s root)");
    else if (index.bytes > INDEX_HTML_MAX_BYTES) problems.push(`cap: game/index.html is ${fmt(index.bytes)} bytes (max ${fmt(INDEX_HTML_MAX_BYTES)})`);
  }

  // screenshots/: plain files in name order, each a PNG or JPEG under the cap.
  const shotsDir = join(outputDir, "screenshots");
  const maxShots = Math.min(dossierCaps.screenshots.max, DOSSIER_MAX_IMAGES);
  const maxShotBytes = Math.min(dossierCaps.screenshots.max_bytes, DOSSIER_MAX_BYTES);
  if (!isDir(shotsDir)) {
    problems.push("screenshots/ is missing or not a directory (it holds the screenshots, the first by name the cover)");
  } else {
    let names: string[];
    try {
      names = readdirSync(shotsDir, { withFileTypes: true })
        .filter((entry) => entry.isFile() && !entry.name.startsWith("."))
        .map((entry) => entry.name)
        .sort();
    } catch {
      problems.push("screenshots/ cannot be read");
      names = [];
    }
    if (names.length === 0) problems.push("screenshots/ holds no image (the first by name is the cover)");
    if (names.length > maxShots) problems.push(`cap: screenshots/ has ${fmt(names.length)} files (max ${fmt(maxShots)}): ${names.join(", ")}`);
    const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const name of names) {
      const path = join(shotsDir, name);
      if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) {
        problems.push(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters, not starting with . or -`);
      }
      const bytes = lstatSync(path).size;
      if (bytes > maxShotBytes) problems.push(`cap: screenshots/${name} is ${fmt(bytes)} bytes (max ${fmt(maxShotBytes)})`);
      const head = Buffer.alloc(8);
      const fd = openSync(path, "r");
      try {
        readSync(fd, head, 0, 8, 0);
      } finally {
        closeSync(fd);
      }
      const isPng = head.equals(pngMagic);
      const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
      if (!isPng && !isJpeg) problems.push(`screenshots/${name} is neither a PNG nor a JPEG (screenshots/ holds only the images)`);
    }
  }
  return problems;
}
