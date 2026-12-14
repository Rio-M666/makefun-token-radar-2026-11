import { copyFileSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const root = fileURLToPath(new URL('.', import.meta.url));

function option(name: string, fallback: string): string {
  const flag = `--${name}`;
  const index = process.argv.indexOf(flag, 2);
  if (index !== -1) {
    const value = process.argv[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`Missing value for ${flag}`);
    return value;
  }
  const inline = process.argv.slice(2).find(arg => arg.startsWith(flag + '='));
  return inline?.slice(flag.length + 1) ?? fallback;
}

function copyAssets(source: string, target: string): void {
  mkdirSync(target, { recursive: true });
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const from = join(source, entry.name);
    const to = join(target, entry.name);
    if (entry.isDirectory()) copyAssets(from, to);
    if (entry.isFile()) copyFileSync(from, to);
  }
}

function run(): void {
  const input = option('input', '/input/snapshot.json');
  const file = statSync(input).isDirectory() ? join(input, 'snapshot.json') : input;
  const output = option('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
  const snapshot = parseSnapshot(readFileSync(file, 'utf8'));
  const { board, radar } = buildRadar(snapshot);
  const issue = boardIssue(board, snapshot);
  if (issue) throw new Error(issue);

  mkdirSync(output, { recursive: true });
  writeFileSync(join(output, 'board.json'), JSON.stringify({ rows: board }) + '\n');
  writeFileSync(join(output, 'data.js'), dataScript(radar));
  for (const directory of ['dashboard', 'screenshots']) {
    copyAssets(join(root, directory), join(output, directory));
  }
  writeFileSync(join(output, 'dossier.json'), buildDossier(output, { text_max_bytes: 65_536 }));
  console.log(`Ranked ${board.length} protocols (${radar.watchlist.length} watchlist, ${radar.setAside.length} set aside, ${radar.live.length} live separated). Output: ${output}`);
}

try {
  run();
} catch (error) {
  console.error('Token radar:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
