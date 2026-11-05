/**
 * Team crests as 16x16 XPM bitmaps. Apps cannot upload images to the Bar, so each logo is
 * fetched already shrunk by ESPN's image resizer, decoded here and sent inline. Until it arrives,
 * or when it cannot be had, a striped shield in the team's colours stands in.
 */

import { generateXpm2 } from "@busy-app/busy-lib";
import type { Team } from "./espn";
import { pngSprite } from "./png";

export const CREST = 16;

/** A bitmap as one character per pixel; `.` is always transparent. */
export interface Sprite {
  palette: Record<string, string>;
  rows: string[];
}

const RESIZER = "https://a.espncdn.com/combiner/i?img={path}&w=16&h=16";
/** Largest crest download accepted; the resizer's are under 2 KiB. */
const MAX_BYTES = 16 * 1024;
const TIMEOUT_MS = 15_000;
/** localStorage key for decoded crests, so a restart does not fetch and decode them again. */
const STORE_KEY = "crests";
/** Crests kept at once, in memory and in storage; the oldest is dropped first. */
const MAX_CRESTS = 12;

/** The generated shield: first and last column of each row, as football.py draws it. */
const SHIELD: ([number, number] | null)[] = [
  null, [1, 14], [1, 14], [1, 14], [1, 14], [1, 14], [1, 14], [1, 14], [1, 14], [1, 14], [2, 13], [3, 12], [4, 10], [5, 9], [6, 8], [7, 7],
];

function inShield(x: number, y: number): boolean {
  const span = SHIELD[y];
  return span !== null && x >= span[0] && x <= span[1];
}

/** Simple striped shield in the team's colours. */
export function generatedCrest(team: Team): Sprite {
  const rows: string[] = [];
  for (let y = 0; y < CREST; y++) {
    let row = "";
    for (let x = 0; x < CREST; x++) row += !inShield(x, y) ? "." : x >= 4 && (x - 4) % 6 < 3 ? "b" : "a";
    rows.push(row);
  }
  return { palette: { a: `#${team.color}`, b: `#${team.alt}` }, rows };
}

/** The XPM2 text for a sprite. */
export function xpm(sprite: Sprite): string {
  return generateXpm2({ palette: { ".": "none", ...sprite.palette }, grid: sprite.rows });
}

/**
 * Crests by team id. `get` answers at once, with the generated shield while the logo is still
 * being fetched; the next redraw picks the logo up.
 */
export class Crests {
  private sprites = new Map<string, Sprite>();
  /** XPM2 text by team id, or `~id` for the generated shield. */
  private xpms = new Map<string, string>();
  private failed = new Set<string>();
  private queue: Team[] = [];
  private busy = false;
  private stopped = false;

  constructor() {
    try {
      const stored = JSON.parse(localStorage.getItem(STORE_KEY) ?? "null") as Record<string, Sprite> | null;
      if (stored) for (const id of Object.keys(stored)) this.sprites.set(id, stored[id]);
    } catch {
      // Nothing stored, or storage unavailable: crests are fetched again.
    }
  }

  /** The crest of `team` as XPM2 text: its logo once fetched, the generated shield until then. */
  get(team: Team): string {
    const sprite = this.sprites.get(team.id);
    const key = sprite ? team.id : `~${team.id}`;
    let data = this.xpms.get(key);
    if (data !== undefined) return data;
    if (!sprite && team.logo && !this.failed.has(team.id) && !this.queue.some((t) => t.id === team.id)) {
      this.queue.push(team);
      this.pump();
    }
    data = xpm(sprite ?? generatedCrest(team));
    // Built once per crest, not on every redraw; a few dozen at most are kept.
    if (this.xpms.size >= 2 * MAX_CRESTS) this.xpms.clear();
    this.xpms.set(key, data);
    return data;
  }

  stop(): void {
    this.stopped = true;
    this.queue = [];
  }

  private pump(): void {
    if (this.busy || this.stopped) return;
    const team = this.queue.shift();
    if (!team) return;
    this.busy = true;
    void fetchCrest(team.logo as string)
      .then((png) => {
        if (this.stopped) return;
        this.add(team.id, pngSprite(png, CREST));
      })
      .catch((err: unknown) => {
        this.failed.add(team.id);
        console.error(`match-tracker: no crest for ${team.abbr}: ${err instanceof Error ? err.message : String(err)}`);
      })
      .then(() => {
        this.busy = false;
        this.pump();
      });
  }

  private add(id: string, sprite: Sprite): void {
    this.sprites.set(id, sprite);
    this.xpms.delete(`~${id}`);
    while (this.sprites.size > MAX_CRESTS) this.sprites.delete(this.sprites.keys().next().value as string);
    // One write per new crest: localStorage rewrites its whole store to flash.
    try {
      const stored: Record<string, Sprite> = {};
      this.sprites.forEach((s, key) => (stored[key] = s));
      localStorage.setItem(STORE_KEY, JSON.stringify(stored));
    } catch {
      // Without storage the crest is fetched again next time.
    }
  }
}

/** The logo at `logo` (an ESPN image URL), shrunk to 16x16 by ESPN, as PNG bytes. */
function fetchCrest(logo: string): Promise<Uint8Array> {
  const path = logo.replace(/^https?:\/\/[^/]+/, "");
  const url = RESIZER.replace("{path}", encodeURIComponent(path));
  return new Promise((resolve, reject) => {
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      reject(new Error("timed out"));
    }, TIMEOUT_MS);
    fetch(url)
      .then((response) => {
        if (late || response.status !== 200) {
          response.text().catch(() => {});
          if (!late) throw new Error(`HTTP ${response.status}`);
          return;
        }
        return response.arrayBuffer().then((buffer) => {
          clearTimeout(timer);
          if (buffer.byteLength > MAX_BYTES) throw new Error("crest too large");
          resolve(new Uint8Array(buffer));
        });
      })
      .catch((err: unknown) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}
