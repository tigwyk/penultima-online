/**
 * Makes the sounds that the game plays into small MP3 files in public/placeholder/sounds, which Git ignores.
 * Needs ffmpeg. Without these files the game has no sounds.
 *
 * Usage: node scripts/copy-sounds.ts "<folder of the Action & VFX Sound Effects Bundle>" "<folder Audio of Kenney's game assets>"
 */
import { execFile } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { SOUNDS, fileOf, type Sound } from '../src/client/sounds.ts';

/** How loud each sound becomes on average, and how near its peak may come to the most there is, both in dB. */
const LOUDNESS = -20;
const PEAK = -1;
/** Longer ones fade out, in seconds. */
const LONGEST = 1.8;
const FADE = 0.5;

const [bundle, kenney] = process.argv.slice(2);
if (!bundle || !kenney) throw new Error('Give the folders of both sound packs');
const ours = (...names: string[]) => names.map((name) => path.join(bundle, `${name}.wav`));
const rpg = (...names: string[]) => names.map((name) => path.join(kenney, 'RPG Audio/Audio', `${name}.ogg`));
const foley = (...names: string[]) => names.map((name) => path.join(kenney, 'Foley Sounds/Audio', `${name}.ogg`));
const impact = (name: string, ...versions: number[]) => versions.map((version) => path.join(kenney, 'Impact Sounds/Audio', `${name}_00${version}.ogg`));

const SOURCES: Record<Sound, string[]> = {
  miss: foley('Woosh/woosh1', 'Woosh/woosh3', 'Woosh/woosh5'),
  blade: [...rpg('knifeSlice', 'knifeSlice2'), ...ours('Flipbook VFX/Flipbook Slash Classic')],
  blunt: impact('impactPunch_heavy', 0, 1, 2),
  fist: impact('impactPunch_medium', 0, 1, 2),
  block: foley('Swords/swordMetal1', 'Swords/swordMetal2', 'Swords/swordMetal3'),
  bow: ours('Anime VFX/Anime Arrow Shot Cast'),
  arrow: ours('Anime VFX/Anime Arrow Shot Hit'),
  special: ours('Pixel Craft VFX/Audio/WAV/Sergi/Critical Attack 02'),
  breath: ours('Stylized VFX/Magic Attacks/Stylized Magic Attack Fire Cast'),
  falls: impact('impactSoft_heavy', 0, 1),
  youdie: impact('impactBell_heavy', 0),
  poisoned: ours('Pixel Craft VFX/Audio/WAV/Sergi/Poison Debuff 02'),
  casting: ours('Trails VFX/Trail Cosmos'),
  fizzle: ours('Flipbook VFX/Flipbook Poison Puff 01'),
  heal: ours('Pixel Craft VFX/Audio/WAV/Sergi/Heal 02'),
  greaterheal: ours('Anime VFX/Anime Heal Cast'),
  cure: ours('Vignette VFX/Vignettes Healing End'),
  firedart: ours('Anime VFX/Anime FireBall Hit'),
  fireball: ours('Stylized VFX/Magic Attacks/Stylized Magic Attack Fire Hit'),
  chill: ours('Stylized VFX/Magic Attacks/Stylized Magic Attack Ice Hit'),
  lightning: ours('Anime VFX/Anime Lightning Hit'),
  poison: ours('Vignette VFX/Vignettes Poison Cast'),
  cast: ours('Realistic Water VFX/Water Generic Splash Small'),
  bite: ours('Realistic Water VFX/Water Ground Splash Small'),
  haul: ours('Realistic Water VFX/Water Ground Splash Big'),
  mine: impact('impactMining', 0, 1, 2),
  chop: [...rpg('chop'), ...impact('impactWood_heavy', 0, 1)],
  anvil: impact('impactMetal_medium', 0, 1, 2),
  workbench: impact('impactPlank_medium', 0, 1, 2),
  forge: ours('Flipbook VFX/Flipbook Fire Burst 01'),
  smash: impact('impactWood_heavy', 3, 4),
  made: rpg('metalLatch'),
  fails: rpg('creak1'),
  gold: rpg('handleCoins', 'handleCoins2'),
  bag: rpg('handleSmallLeather', 'handleSmallLeather2'),
  chest: ours('Pixel Craft VFX/Audio/WAV/Sergi/Chest Open 02'),
  lock: rpg('metalClick'),
  breaks: impact('impactTin_medium', 0, 1),
  bandage: rpg('cloth1', 'cloth2'),
  potion: ours('Flipbook VFX/Flipbook Liquid Hit 04'),
  map: rpg('bookFlip1', 'bookFlip2'),
  dug: ours('Sand VFX/Sand Rock Hit 01'),
  found: ours('Anime VFX/Anime Pick Up'),
  tenth: ours('Level Up VFX/Level Up 01'),
};

const run = promisify(execFile);
const target = path.join(import.meta.dirname, '../public/placeholder/sounds');
await rm(target, { recursive: true, force: true });
await mkdir(target, { recursive: true });

// Without the silence at both ends, so that a blow and its sound come together.
const trim = 'silenceremove=start_periods=1:start_threshold=-50dB,areverse';
const cut = `${trim},${trim},atrim=end=${LONGEST},afade=t=out:st=${LONGEST - FADE}:d=${FADE}`;
for (const [sound, sources] of Object.entries(SOURCES) as [Sound, string[]][]) {
  if (sources.length !== SOUNDS[sound]) throw new Error(`${sound} should have ${SOUNDS[sound]} versions`);
  await Promise.all(sources.map(async (source, i) => {
    const { stderr } = await run('ffmpeg', ['-hide_banner', '-i', source, '-af', `${cut},volumedetect`, '-f', 'null', '-']);
    const level = (name: string) => Number(new RegExp(`${name}_volume: (\\S+)`).exec(stderr)![1]);
    const gain = Math.min(LOUDNESS - level('mean'), PEAK - level('max'));
    await run('ffmpeg', ['-y', '-v', 'error', '-i', source, '-af', `${cut},volume=${gain.toFixed(2)}dB`, '-map_metadata', '-1', '-ac', '1', '-ar', '44100', '-b:a', '96k', path.join(target, `${fileOf(sound, i + 1)}.mp3`)]);
    console.log(`${fileOf(sound, i + 1)}: mean ${(level('mean') + gain).toFixed(0)} dB, peak ${(level('max') + gain).toFixed(0)} dB`);
  }));
}
