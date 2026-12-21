/**
 * Test unitaire du gestionnaire audio (T-019) : src/audio/AudioManager.ts + WebAudioBackend.ts.
 * Compile les modules TS en strict vers un dossier temporaire, les importe dans Node,
 * puis valide avec un faux backend journalisant : 14 SFX + 2 BGM jouables,
 * cache de buffers (1 par nom), pool round-robin sans glitch au rejeu rapide,
 * libération des slots via onEnded, volumes (clamp, NaN→0, propagation master×bus),
 * BGM (no-op même nom, fondu au changement), unlock/init idempotents,
 * createAudioManager() → null en Node, dispose ferme le backend une seule fois.
 * Zéro framework : `node tests/audio.unit.mjs`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'src');
const out = mkdtempSync(join(tmpdir(), 'audio-unit-'));

let failures = 0;
const check = (name, cond, detail = '') => {
  if (cond) {
    console.log(`  OK   ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
};
const eq = (name, actual, expected) =>
  check(name, JSON.stringify(actual) === JSON.stringify(expected), `${JSON.stringify(actual)} != ${JSON.stringify(expected)}`);

// 1) Compilation strict (options du projet).
const tscBin = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
try {
  execFileSync(process.execPath, [
    tscBin,
    '--strict', '--target', 'ES2022', '--module', 'CommonJS',
    '--moduleResolution', 'Node10', '--noUncheckedIndexedAccess',
    '--exactOptionalPropertyTypes', '--outDir', out, join(src, 'audio', 'AudioManager.ts'),
  ], { stdio: 'pipe' });
  console.log('  OK   tsc --strict compile AudioManager.ts');
} catch (e) {
  failures++;
  console.error('  FAIL tsc --strict compile AudioManager.ts\n' + String(e.stderr ?? e));
}

writeFileSync(join(out, 'package.json'), '{"type":"commonjs"}');
const { createAudioManager, createAudioManagerWith } = await import(pathToFileURL(join(out, 'audio', 'AudioManager.js')).href);
const { isWebAudioAvailable } = await import(pathToFileURL(join(out, 'audio', 'WebAudioBackend.js')).href);
const { AUDIO, SFX_NAMES, BGM_NAMES } = await import(pathToFileURL(join(out, 'config', 'GameConfig.js')).href);

/**
 * Faux backend journalisant : `buffers` (1 par createBuffer), `voices` (journal ordonné
 * de {buffer, volume, loop, stops[]}), `resumes`, `closes`. `finish(i)` déclenche
 * onEnded de la voix i (une seule fois, comme source.onended).
 */
function makeBackend() {
  const b = { buffers: [], voices: [], resumes: 0, closes: 0, endedFired: 0 };
  b.createBuffer = (samples) => {
    const handle = { duration: samples.length / AUDIO.sampleRate, samples };
    b.buffers.push(handle);
    return handle;
  };
  b.createVoice = (buffer, volume, loop) => {
    const voice = { buffer, volume, loop, stops: [], ended: 0 };
    voice.stop = (fade) => { voice.stops.push(fade); };
    voice.setVolume = (v) => { voice.volume = v; };
    voice.onEnded = (cb) => {
      voice.onendedCb = cb;
      // Simule source.onended : si déjà terminé, rappel immédiat (une seule fois).
      if (voice.done) { voice.ended++; cb(); }
    };
    b.voices.push(voice);
    return voice;
  };
  b.resume = () => { b.resumes++; };
  b.state = () => 'suspended';
  b.close = () => { b.closes++; };
  b.finish = (i) => {
    const v = b.voices[i];
    if (v && !v.done) { v.done = true; v.ended++; if (v.onendedCb) v.onendedCb(); }
  };
  return b;
}

// 2) Les 14 SFX + 2 BGM sont jouables ; buffers mis en cache (1 par nom).
{
  const backend = makeBackend();
  const am = createAudioManagerWith(backend);
  am.init();
  eq('init : 1 buffer par nom (14 SFX + 2 BGM)', backend.buffers.length, SFX_NAMES.length + BGM_NAMES.length);
  am.init(); // idempotent
  eq('init : idempotent (pas de doublons)', backend.buffers.length, SFX_NAMES.length + BGM_NAMES.length);
  for (const name of SFX_NAMES) am.playSfx(name);
  eq('playSfx : 1 voix par lecture (14)', backend.voices.length, SFX_NAMES.length);
  am.playBgm(BGM_NAMES[0]);
  eq('playBgm : 1 voix de boucle', backend.voices.length, SFX_NAMES.length + 1);
  eq('playBgm : loop=true', backend.voices.at(-1).loop, true);
  am.playBgm(BGM_NAMES[1]);
  am.stopBgm();
  // Cache : rejouer punch_light ne recrée pas de buffer (seulement des voix).
  const buffersBefore = backend.buffers.length;
  am.playSfx('punch_light');
  eq('cache : playSfx ne recrée aucun buffer', backend.buffers.length, buffersBefore);
  check('buffers : durée > 0 pour tous', backend.buffers.every((h) => h.duration > 0));
}

// 3) Rejeu rapide : 50× punch_light → 50 voix, 1 seul buffer, pool borné, round-robin.
{
  const backend = makeBackend();
  const am = createAudioManagerWith(backend);
  am.init();
  for (let i = 0; i < 50; i++) am.playSfx('punch_light');
  const punch = backend.voices;
  eq('rejeu rapide : 50 voix créées', punch.length, 50);
  check('rejeu rapide : toutes les voix partagent le même buffer', punch.every((v) => v.buffer === punch[0].buffer));
  check('rejeu rapide : activeSfxVoices ≤ sfxPoolSize', am.activeSfxVoices('punch_light') <= AUDIO.sfxPoolSize,
    `${am.activeSfxVoices('punch_light')} > ${AUDIO.sfxPoolSize}`);
  // Round-robin : la voix 0 est écrasée par la 5e lecture (pool de 4), fondu sfxFadeSeconds.
  const stopped = punch.filter((v) => v.stops.length > 0);
  check('rejeu rapide : chaque écrasement utilise sfxFadeSeconds', stopped.every((v) => v.stops.every((f) => f === AUDIO.sfxFadeSeconds)));
  eq('rejeu rapide : 46 voix écrasées (50 - pool 4)', stopped.length, 50 - AUDIO.sfxPoolSize);
  eq('rejeu rapide : l\'écrasement suit l\'ordre round-robin (voix 0 d\'abord)', punch[0].stops.length, 1);
}

// 4) Libération des slots via onEnded : pas de croissance illimitée.
{
  const backend = makeBackend();
  const am = createAudioManagerWith(backend);
  am.init();
  for (let i = 0; i < 200; i++) {
    am.playSfx('kick_light');
    if (i % 2 === 0) backend.finish(backend.voices.length - 1);
  }
  check('pool : activeSfxVoices reste ≤ poolSize après 200 lectures', am.activeSfxVoices('kick_light') <= AUDIO.sfxPoolSize);
  for (const v of backend.voices) backend.finish(backend.voices.indexOf(v));
  eq('pool : tous les sons terminés → 0 voix active', am.activeSfxVoices('kick_light'), 0);
  backend.finish(backend.voices.length - 1); // double finish : rappel unique
  const last = backend.voices.at(-1);
  eq('pool : onEnded déclenché une seule fois par voix', last.ended, 1);
}

// 5) Volumes : master × bus, clamp [0,1], NaN → 0, propagation aux voix actives.
{
  const backend = makeBackend();
  const am = createAudioManagerWith(backend);
  am.init();
  am.playSfx('block');
  am.playBgm('menu_theme');
  eq('volume : voix SFX au volume initial master×sfx', backend.voices[0].volume, AUDIO.master * AUDIO.sfx);
  eq('volume : voix BGM au volume initial master×bgm', backend.voices[1].volume, AUDIO.master * AUDIO.bgm);
  am.setMasterVolume(0.5);
  eq('volume : setMasterVolume(0.5) → SFX à 0.5×sfx', backend.voices[0].volume, 0.5 * AUDIO.sfx);
  eq('volume : setMasterVolume(0.5) → BGM à 0.5×bgm', backend.voices[1].volume, 0.5 * AUDIO.bgm);
  am.setSfxVolume(0.8);
  eq('volume : setSfxVolume → voix SFX à master×0.8', backend.voices[0].volume, 0.5 * 0.8);
  am.setBgmVolume(0.25);
  eq('volume : setBgmVolume → voix BGM à master×0.25', backend.voices[1].volume, 0.5 * 0.25);
  am.setMasterVolume(2);
  eq('volume : clamp haut (2 → 1)', am.getMasterVolume(), 1);
  am.setSfxVolume(-1);
  eq('volume : clamp bas (-1 → 0)', am.getSfxVolume(), 0);
  am.setMasterVolume(NaN);
  eq('volume : NaN → 0', am.getMasterVolume(), 0);
  eq('volume : NaN master → voix SFX muettes', backend.voices[0].volume, 0);
  eq('volume : NaN master → voix BGM muettes', backend.voices[1].volume, 0);
}

// 6) BGM : no-op même nom, changement = fondu de l'ancien, stopBgm.
{
  const backend = makeBackend();
  const am = createAudioManagerWith(backend);
  am.init();
  am.playBgm('fight_theme');
  am.playBgm('fight_theme');
  eq('bgm : même nom → no-op (1 voix)', backend.voices.length, 1);
  am.playBgm('menu_theme');
  eq('bgm : changement de nom → 1 nouvelle voix', backend.voices.length, 2);
  eq('bgm : ancien thème arrêté avec bgmFadeSeconds', backend.voices[0].stops, [AUDIO.bgmFadeSeconds]);
  eq('bgm : nouvelle voix en boucle', backend.voices[1].loop, true);
  am.stopBgm();
  eq('bgm : stopBgm arrête la voix en cours', backend.voices[1].stops, [AUDIO.bgmFadeSeconds]);
  am.stopBgm(); // idempotent
  eq('bgm : stopBgm idempotent', backend.voices[1].stops.length, 1);
}

// 7) unlock() resume le contexte ; playSfx avant init = no-op silencieux.
{
  const backend = makeBackend();
  const am = createAudioManagerWith(backend);
  am.playSfx('ko');
  am.playBgm('fight_theme');
  eq('avant init : aucune voix, aucun buffer', [backend.voices.length, backend.buffers.length], [0, 0]);
  am.unlock();
  eq('unlock : resume() appelé', backend.resumes, 1);
  am.unlock();
  eq('unlock : init idempotent (buffers non dupliqués)', backend.buffers.length, SFX_NAMES.length + BGM_NAMES.length);
  am.playSfx('ko');
  eq('après unlock : voix jouable', backend.voices.length, 1);
}

// 8) createAudioManager() en Node → null ; isWebAudioAvailable() → false.
{
  eq('Node : createAudioManager() → null', createAudioManager(), null);
  eq('Node : isWebAudioAvailable() → false', isWebAudioAvailable(), false);
}

// 9) dispose : ferme le backend une seule fois, no-op ensuite.
{
  const backend = makeBackend();
  const am = createAudioManagerWith(backend);
  am.init();
  am.playSfx('dash');
  am.playBgm('fight_theme');
  am.dispose();
  am.dispose();
  eq('dispose : backend.close() une seule fois', backend.closes, 1);
  const voices = backend.voices.length;
  am.playSfx('dash');
  am.playBgm('menu_theme');
  am.unlock();
  eq('après dispose : plus aucune voix ni resume', [backend.voices.length, backend.resumes], [voices, 0]);
  eq('après dispose : activeSfxVoices → 0', am.activeSfxVoices('dash'), 0);
}

rmSync(out, { recursive: true, force: true });
console.log(failures === 0 ? '\naudio.unit : OK' : `\naudio.unit : ${failures} échec(s)`);
process.exit(failures === 0 ? 0 : 1);