/**
 * Makes the purchased music that the game plays into small MP3 files in public/placeholder/music, which Git ignores.
 * Needs ffmpeg. Without these files the game is silent.
 *
 * Usage: node scripts/copy-music.ts "<folder of the Fantasy Ambience Complete Collection>" "<folder of the Ultimate RPG Music Collection>"
 */
import { execFile } from 'node:child_process';
import { mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { PIECES } from '../src/client/music.ts';

/** How loud every piece becomes, in LUFS, and how near its peaks may come to the most there is, in dB. */
const LOUDNESS = -20;
const PEAK = -1;

const folders = process.argv.slice(2);
if (folders.length === 0) throw new Error('Give the folders of the music packs');
const run = promisify(execFile);
const target = path.join(import.meta.dirname, '../public/placeholder/music');
await mkdir(target, { recursive: true });

/** `Dark_Forest_(FADEOUT).wav` is the piece `dark-forest`. The versions that loop are left out. */
const nameOf = (file: string) => path.basename(file, '.wav').replace(/_[([]FADEOUT[)\]]$/, '').toLowerCase().replaceAll('_', '-');
const files = (await Promise.all(folders.map(async (folder) => (await readdir(folder, { recursive: true })).map((file) => path.join(folder, file))))).flat()
  .filter((file) => file.endsWith('.wav'));

for (const piece of new Set(Object.values(PIECES).flat())) {
  const source = files.find((file) => nameOf(file) === piece);
  if (!source) throw new Error(`There is no ${piece} in these folders`);
  const { stderr } = await run('ffmpeg', ['-hide_banner', '-i', source, '-af', 'loudnorm=print_format=json', '-f', 'null', '-']);
  const { input_i, input_tp } = JSON.parse(stderr.slice(stderr.lastIndexOf('{'), stderr.lastIndexOf('}') + 1)) as Record<string, string>;
  // The same change from start to end, so that quiet parts stay quiet.
  const gain = Math.min(LOUDNESS - Number(input_i), PEAK - Number(input_tp));
  await run('ffmpeg', ['-y', '-v', 'error', '-i', source, '-af', `volume=${gain.toFixed(2)}dB`, '-map_metadata', '-1', '-ar', '44100', '-b:a', '128k', path.join(target, `${piece}.mp3`)]);
  console.log(`${piece}: ${gain.toFixed(1)} dB`);
}
