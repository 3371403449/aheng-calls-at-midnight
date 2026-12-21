export const CUES = Object.freeze([
  Object.freeze({ id: 'suona-opening', file: 'suona-opening.wav', durationSec: 3.2, loop: false, gainDb: -9, description: 'Distant, breathy suona phrase.' }),
  Object.freeze({ id: 'sedan-wheels', file: 'sedan-wheels.wav', durationSec: 4, loop: true, gainDb: -16, description: 'Quiet wooden wheel rumble and creaks.' }),
  Object.freeze({ id: 'paper-rustle', file: 'paper-rustle.wav', durationSec: 1.8, loop: false, gainDb: -12, description: 'Restrained paper figure rustle.' }),
  Object.freeze({ id: 'bridge-water', file: 'bridge-water.wav', durationSec: 4, loop: true, gainDb: -15, description: 'Dark water and sparse droplets.' }),
  Object.freeze({ id: 'wedding-brush', file: 'wedding-brush.wav', durationSec: 2.2, loop: false, gainDb: -10, description: 'Brush, ink scratch, and seal thump.' })
]);
export const cueRegistry = Object.freeze(Object.fromEntries(CUES.map(c => [c.id, c])));
export function cueUrl(cue, baseUrl = '') { return `${String(baseUrl).replace(/\/$/, '')}/audio/${encodeURIComponent(cue.file)}`; }
export function playbackInstruction(cue, { baseUrl = '' } = {}) { return { type: 'sfx', cue: cue.id, url: cueUrl(cue, baseUrl), loop: cue.loop, gainDb: cue.gainDb }; }
export function cuesForTransition(before = {}, after = {}) {
  const ids = [];
  if (before.beat === 0 && after.beat === 0 && !before.ended && !after.ended) return [];
  if (after.ending && !before.ending) ids.push(({ sealed: 'wedding-brush', taken: 'suona-opening', release: 'bridge-water' })[after.ending]);
  else if (after.beat > before.beat) {
    if (after.beat === 2) ids.push('bridge-water', 'paper-rustle');
    if (after.beat === 3) ids.push('suona-opening', 'paper-rustle');
  }
  return [...new Set(ids)].filter(Boolean).map(id => cueRegistry[id]);
}
