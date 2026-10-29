/**
 * Frames for the 72x16 front display, Google-scorecard style:
 *
 *     [home crest 16x16]   2 - 1    [away crest 16x16]
 *                         ● 67'
 *
 * Elements are placed by anchor point rather than with busy-lib's layout tree: the crests, card
 * marks and live dot sit at fixed pixels, which the anchors give directly.
 */

import { textWidth } from "@busy-app/busy-lib";
import { CREST } from "./crests";
import type { Match, MatchEvent, Team } from "./espn";
import type { Element } from "./screen";
import { player } from "./text";

export const W = 72;
export const H = 16;

export const WHITE = "#FFFFFFFF";
export const GREY = "#8A8A8AFF";
export const GREEN = "#22DD55FF";
export const RED = "#FF3030FF";
export const YELLOW = "#FFD400FF";
const BLACK = "#000000FF";

/** Scroll speed in pixels per minute: 25 px/s. */
const SCROLL_RATE = 1500;
const SCROLL_DELAY_MS = 300;

export interface Clock {
  /** ms since the epoch. */
  now: number;
  /** The Bar's time zone offset, in ms. */
  offset: number;
}

/** The Bar's local time for `ms`, read with the getUTC* methods. */
function local(ms: number, clock: Clock): Date {
  return new Date(ms + clock.offset);
}

const pad = (n: number) => String(n).padStart(2, "0");

function rect(id: string, x: number, y: number, width: number, height: number, color: string): Element {
  return { id, type: "rectangle", x, y, width, height, fill: "solid", fill_colors: [color], border_width: 0 };
}

/**
 * Fonts as literal `font:` properties: the build bundles glyph metrics only for fonts named that
 * way, and `textWidth` throws for any other.
 */
const FONT = {
  small: { font: "small" },
  bold: { font: "bold" },
  normal: { font: "normal" },
  extra_large: { font: "extra_large" },
} as const;

function text(id: string, value: string, x: number, y: number, align: "top_mid" | "bottom_mid" | "center" | "mid_left",
  font: keyof typeof FONT, color: string): Element {
  return { id, type: "text", text: value || " ", x, y, align, ...FONT[font], color };
}

/** Text scrolling in a box `width` px wide starting at `x`, when it does not fit. */
function scroller(id: string, value: string, x: number, width: number): Element {
  return { id, type: "text", text: value || " ", x, y: 8, align: "mid_left", font: "normal", color: WHITE, width,
    scroll_rate: SCROLL_RATE, scroll_start_delay: SCROLL_DELAY_MS };
}

/**
 * How long scrolling `value` in a box `box` px wide takes to show its last character, plus 1.5 s
 * to read it, in ms.
 */
export function readMs(value: string, box: number): number {
  return 300 + Math.max(0, textWidth(value, "normal") - box) / (SCROLL_RATE / 60000) + 1500;
}

/** 'FT' for today's results, 'FT 20/9' for older ones. */
function resultLabel(m: Match, clock: Clock): string {
  const k = local(m.kickoff, clock);
  const t = local(clock.now, clock);
  if (k.getUTCFullYear() === t.getUTCFullYear() && k.getUTCMonth() === t.getUTCMonth() && k.getUTCDate() === t.getUTCDate()) {
    return m.clock;
  }
  return `${m.clock} ${k.getUTCDate()}/${k.getUTCMonth() + 1}`;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** '15:00' today, 'Sat 15:00' within the week, '12/11 20:45' after; 37 px at most in the small font. */
function kickoffLabel(m: Match, clock: Clock): string {
  const k = local(m.kickoff, clock);
  const t = local(clock.now, clock);
  const time = `${pad(k.getUTCHours())}:${pad(k.getUTCMinutes())}`;
  const days = Math.round((Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate()) -
    Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate())) / 86_400_000);
  if (days <= 0) return time;
  if (days < 7) return `${WEEKDAYS[k.getUTCDay()]} ${time}`;
  return `${k.getUTCDate()}/${k.getUTCMonth() + 1} ${time}`;
}

/** Yellow cards of `team`, without players later sent off: they show only the red. */
export function liveYellows(m: Match, team: string): MatchEvent[] {
  const sentOff = new Set(m.reds.filter((c) => c.team === team).map((c) => player(c.label)).filter((p) => p !== ""));
  return m.yellows.filter((c) => c.team === team && !sentOff.has(player(c.label)));
}

export interface ScoreboardOptions {
  /** true/false forces the team codes or the score in the middle; undefined alternates every 2 s. */
  codes?: boolean;
  /** Replaces the minute / result / kick-off line, e.g. "2/4" while browsing with the wheel. */
  status?: string;
}

/** `crest` gives a team's crest as XPM2 text. */
export function scoreboard(m: Match, crest: (team: Team) => string, clock: Clock, options: ScoreboardOptions = {}): Element[] {
  const seconds = Math.floor(clock.now / 1000);
  const codes = options.codes ?? Math.floor(seconds / 2) % 2 === 1;
  const status = options.status;
  const elements: Element[] = [
    { id: "home", type: "xpmbitmap", x: 0, y: 0, data: crest(m.home) },
    { id: "away", type: "xpmbitmap", x: W - CREST, y: 0, data: crest(m.away) },
  ];
  if (m.state === "pre") {
    elements.push(
      text("score", `${m.home.abbr} v ${m.away.abbr}`, 36, 1, "top_mid", "small", WHITE),
      text("st", status ?? kickoffLabel(m, clock), 36, 16, "bottom_mid", "small", status ? WHITE : GREY),
    );
    return elements;
  }
  const live = m.state === "in" && status === undefined; // no live dot while browsing
  // The codes only fit in the small font: 34 px between the card marks, "BAR-RMA" in bold is 49.
  elements.push(codes
    ? text("score", `${m.home.abbr}-${m.away.abbr}`, 36, 1, "top_mid", "small", WHITE)
    : text("score", `${m.home.score ?? 0}-${m.away.score ?? 0}`, 36, 0, "top_mid", "bold", WHITE));
  elements.push(text("st", status ?? (live ? m.clock : resultLabel(m, clock)), live ? 38 : 36, 16, "bottom_mid", "small",
    status ? WHITE : live ? GREEN : GREY));
  // Red cards next to each crest, like Google's score card; yellows in a thinner row below.
  const sides: [string, Team, number, number][] = [["h", m.home, CREST + 1, 1], ["a", m.away, W - CREST - 1, -1]];
  for (const [side, team, edge, dir] of sides) {
    const reds = m.reds.filter((c) => c.team === team.id).length;
    for (let k = 0; k < Math.min(reds, 5); k++) {
      elements.push(rect(`red${side}${k}`, dir > 0 ? edge + k * 3 : edge - 2 - k * 3, 1, 2, 4, RED));
    }
    const yellows = Math.min(5, liveYellows(m, team.id).length);
    for (let k = 0; k < yellows; k++) {
      elements.push(rect(`yel${side}${k}`, dir > 0 ? edge + k * 2 : edge - 1 - k * 2, 6, 1, 3, YELLOW));
    }
  }
  if (live) {
    // Blinking "live" dot left of the minute.
    const x = 38 - Math.floor(textWidth(m.clock, "small") / 2) - 4;
    elements.push(rect("dot", x, 12, 2, 2, seconds % 2 === 0 ? RED : BLACK));
  }
  return elements;
}

/** The black screen for alerts-only mode: an element rather than none, so the Bar's own screens do not show through. */
export function blank(): Element[] {
  return [rect("off", 0, 0, W, H, BLACK)];
}

export function noMatches(message: string): Element[] {
  return [text("none", message, 36, 8, "center", "small", GREY)];
}

/** The wheel's first stop: back to automatic rotation (or the black screen). */
export function browseAuto(alertsOnly: boolean): Element[] {
  return [
    text("auto", "AUTO", 36, 0, "top_mid", "bold", WHITE),
    text("sub", alertsOnly ? "alerts only" : "rotate", 36, 16, "bottom_mid", "small", GREY),
  ];
}

/** Black or white, whichever reads better on `hex6`. */
function contrast(hex6: string): string {
  const r = parseInt(hex6.slice(0, 2), 16);
  const g = parseInt(hex6.slice(2, 4), 16);
  const b = parseInt(hex6.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? BLACK : WHITE;
}

/** GOAL! on the team's colour, and in it on black: the two frames of the flash. */
export function goalFlash(team: Team, lit: boolean): Element[] {
  const c = `#${team.color}FF`;
  return [rect("bg", 0, 0, W, H, lit ? c : BLACK), text("g", "GOAL!", 36, 8, "center", "extra_large", lit ? contrast(team.color) : c)];
}

/** Who scored, scrolling after `head`: "BAR  L. Yamal 67'", or "BAR-RMA  BAR  L. Yamal 67'" in AUTO. */
export function goalInfo(head: string, scorer: string): Element[] {
  return [scroller("who", `${head}  ${scorer}`, 0, W)];
}

export const CARD_TEXT_X = 14;

/** A card in `color` with the booked / sent-off player scrolling beside it. */
export function cardAlert(head: string, label: string, color: string): Element[] {
  return [rect("card", 3, 2, 7, 12, color), scroller("who", `${head}  ${label}`, CARD_TEXT_X, W - CARD_TEXT_X)];
}
