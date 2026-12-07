/**
 * Team crests as 16x16 XPM bitmaps: a striped shield in the team's colours. Clubs' own logos are
 * their trademarks, so the app draws none of them and downloads no images.
 */

import { generateXpm2 } from "@busy-app/busy-lib";
import type { Team } from "./espn";

export const CREST = 16;

/** A bitmap as one character per pixel; `.` is always transparent. */
export interface Sprite {
  palette: Record<string, string>;
  rows: string[];
}

/** Where earlier builds kept downloaded logos: removed once, to free the flash. */
const OLD_STORE_KEY = "crests";
/** Shields kept at once; a few dozen teams at most are on screen in a session. */
const MAX_CRESTS = 24;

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

/** Shields by team id, built once each rather than on every redraw. */
export class Crests {
  private xpms = new Map<string, string>();

  constructor() {
    try {
      if (localStorage.getItem(OLD_STORE_KEY) !== null) localStorage.removeItem(OLD_STORE_KEY);
    } catch {
      // Storage unavailable: nothing to clean up.
    }
  }

  /** The shield of `team` as XPM2 text. */
  get(team: Team): string {
    let data = this.xpms.get(team.id);
    if (data !== undefined) return data;
    data = xpm(generatedCrest(team));
    if (this.xpms.size >= MAX_CRESTS) this.xpms.clear();
    this.xpms.set(team.id, data);
    return data;
  }
}
