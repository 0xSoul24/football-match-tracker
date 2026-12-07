// Generates the alert sounds in src/sounds/, the same notes football.py plays: run `npm run sounds`
// and commit the result. A .snd is headerless 16-bit little-endian mono PCM at 44.1 kHz, like the
// Bar's stock sounds.

import { mkdirSync, writeFileSync } from "node:fs";

const RATE = 44100;
const WHISTLE = 2800; // Hz, about a referee's pea whistle

// name -> [notes as [hz, seconds, trill hz], gain]; hz 0 is a rest
const SOUNDS = {
  goal: [[[523, 0.12, 0], [659, 0.12, 0], [784, 0.12, 0], [1047, 0.5, 0]], 0.45], // C-E-G-C fanfare
  red: [[[WHISTLE, 0.18, 30], [0, 0.1, 0], [WHISTLE, 0.6, 30]], 0.4], // short-long whistle
  yellow: [[[WHISTLE, 0.3, 30]], 0.3], // one short whistle
  sub: [[[784, 0.12, 0], [0, 0.04, 0], [523, 0.2, 0]], 0.25], // soft ding-dong
  start: [[[WHISTLE, 0.5, 30]], 0.3], // one long blast: kick-off, second half, extra time
  pause: [[[WHISTLE, 0.25, 30], [0, 0.12, 0], [WHISTLE, 0.45, 30]], 0.3], // two blasts: a break or a stoppage
  end: [[[WHISTLE, 0.25, 30], [0, 0.12, 0], [WHISTLE, 0.25, 30], [0, 0.12, 0], [WHISTLE, 0.7, 30]], 0.3], // full time
};

/** A trill wobbles pitch and volume like the pea in a referee's whistle. */
function pcm(notes, gain) {
  const samples = [];
  for (const [hz, secs, trill] of notes) {
    const n = Math.trunc(RATE * secs);
    const fade = Math.max(1, Math.min(Math.floor(n / 2), Math.floor(RATE / 200))); // 5 ms ramps so notes don't click
    let phase = 0;
    for (let k = 0; k < n; k++) {
      const wob = trill ? Math.sin((2 * Math.PI * trill * k) / RATE) : 0;
      phase += (2 * Math.PI * hz * (1 + 0.04 * wob)) / RATE;
      const a = hz ? gain * Math.min(1, k / fade, (n - k) / fade) * (0.8 + 0.2 * wob) : 0;
      samples.push(Math.trunc(32767 * a * Math.sin(phase)));
    }
  }
  const bytes = Buffer.alloc(samples.length * 2);
  samples.forEach((s, i) => bytes.writeInt16LE(s, i * 2));
  return bytes;
}

const dir = new URL("../src/sounds/", import.meta.url);
mkdirSync(dir, { recursive: true });
for (const [name, [notes, gain]] of Object.entries(SOUNDS)) {
  writeFileSync(new URL(`${name}.snd`, dir), pcm(notes, gain));
}
