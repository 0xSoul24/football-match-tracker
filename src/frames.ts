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
import { CREST, xpm } from "./crests";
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
  tiny: { font: "tiny" },
  small: { font: "small" },
  bold: { font: "bold" },
  normal: { font: "normal" },
  extra_large: { font: "extra_large" },
} as const;

function text(id: string, value: string, x: number, y: number,
  align: "top_mid" | "bottom_mid" | "center" | "mid_left" | "top_left" | "top_right",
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
  // A match called off before kick-off has no score to show, whatever state ESPN gives it.
  const off = m.phase === "postponed" || m.phase === "canceled";
  if (m.state === "pre" || off) {
    elements.push(
      text("score", `${m.home.abbr} v ${m.away.abbr}`, 36, 1, "top_mid", "small", WHITE),
      text("st", status ?? (off ? m.clock : kickoffLabel(m, clock)), 36, 16, "bottom_mid", "small",
        status ? WHITE : off ? YELLOW : GREY),
    );
    return elements;
  }
  const halted = m.phase === "delayed" || m.phase === "suspended";
  const live = m.state === "in" && status === undefined; // no live dot while browsing
  const reds = (team: Team) => m.reds.filter((c) => c.team === team.id).length;
  const yellows = (team: Team) => liveYellows(m, team.id).length;
  // Card counts beside the marks leave about 23 px for the line under the score.
  const crowded = [m.home, m.away].some((t) => reds(t) > 1 || yellows(t) > 1);
  const pens = crowded ? "P" : "Pens";
  let label = live ? m.clock : resultLabel(m, clock);
  if (live) {
    if (m.phase === "pens") label = `${pens} ${m.home.pens ?? 0}-${m.away.pens ?? 0}`;
  } else if (m.state === "post" && m.home.pens !== null && m.away.pens !== null && codes) {
    // Decided on penalties: the shootout score alternates with the result, like the codes with the score.
    label = `${pens} ${m.home.pens}-${m.away.pens}`;
  } else if (crowded && label.includes(" ")) {
    // "FT 13/10" runs into the card counts: "FT" under the score, "13/10" under the team codes.
    const space = label.indexOf(" ");
    label = codes ? label.slice(space + 1) : label.slice(0, space);
  }
  // The codes only fit in a small font ("BAR-RMA" in bold is 49 px); 'tiny' is as wide as 'small'
  // but stays in rows 1-4, leaving rows 5+ free for the card marks below it.
  elements.push(codes
    ? text("score", `${m.home.abbr}-${m.away.abbr}`, 36, 0, "top_mid", "tiny", WHITE)
    : text("score", `${m.home.score ?? 0}-${m.away.score ?? 0}`, 36, 0, "top_mid", "bold", WHITE));
  // The dot only while the ball is in play: not in the breaks, not while play is stopped, and not
  // beside the wider shootout score.
  const dot = live && (m.phase === "1h" || m.phase === "2h" || m.phase === "et1" || m.phase === "et2");
  elements.push(text("st", status ?? (label || "-"), dot ? 38 : 36, 16, "bottom_mid", "small",
    status ? WHITE : halted || m.phase === "abandoned" ? YELLOW : live ? GREEN : GREY));
  // Cards next to each crest, like Google's score card: one mark per colour, with the count beside
  // it when there is more than one. Reds in rows 5-9, below the team codes, yellows in rows 11-15;
  // a player later sent off shows only the red.
  const kinds: [string, string, number, (team: Team) => number][] = [["red", RED, 5, reds], ["yel", YELLOW, 11, yellows]];
  const sides: [string, Team, number][] = [["h", m.home, CREST + 1], ["a", m.away, W - CREST - 3]];
  for (const [kind, color, y, count] of kinds) {
    for (const [side, team, x] of sides) {
      const n = count(team);
      if (n === 0) continue;
      elements.push(rect(`${kind}${side}`, x, y, 2, 5, color));
      if (n > 1) {
        // White, in 'small' ('tiny' digits are too cramped): its glyphs start two rows below y,
        // level with the mark. The count goes on the side away from the crest.
        const home = side === "h";
        elements.push(text(`${kind}${side}n`, String(n), home ? x + 3 : x, y - 2, home ? "top_left" : "top_right", "small", WHITE));
      }
    }
  }
  if (dot) {
    // Blinking "live" dot left of the minute, right of the card counts.
    const x = Math.max(CREST + 8, 38 - Math.floor(textWidth(m.clock, "small") / 2) - 4);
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

/** Green arrow up (player on) beside a red arrow down (player off), like ESPN's timeline. */
const SUB_ICON = xpm({
  palette: { g: GREEN.slice(0, 7), r: RED.slice(0, 7) },
  rows: [
    "..g.....r..",
    "..g.....r..",
    ".ggg....r..",
    ".ggg....r..",
    "ggggg...r..",
    "..g.....r..",
    "..g.....r..",
    "..g.....r..",
    "..g.....r..",
    "..g...rrrrr",
    "..g....rrr.",
    "..g....rrr.",
    "..g.....r..",
    "..g.....r..",
  ],
});

/** The sub icon with who came on and off scrolling beside it. */
export function subAlert(head: string, label: string): Element[] {
  return [
    { id: "icon", type: "xpmbitmap", x: 1, y: 1, data: SUB_ICON },
    scroller("who", `${head}  ${label}`, CARD_TEXT_X, W - CARD_TEXT_X),
  ];
}

/** A shootout kick scored: a "P" in the team's colour with the taker scrolling beside it. */
export function kickAlert(head: string, taker: string, team: Team): Element[] {
  return [
    rect("card", 1, 1, 10, 14, `#${team.color}FF`),
    text("p", "P", 6, 8, "center", "bold", contrast(team.color)),
    scroller("who", `${head}  ${taker}`, CARD_TEXT_X, W - CARD_TEXT_X),
  ];
}

/** A change of phase, "HALF-TIME", above the match and its score: "BAR 2-1 RMA". */
export function phaseAlert(title: string, line: string): Element[] {
  return [
    text("ph", title, 36, 1, "top_mid", "small", WHITE),
    text("line", line, 36, 16, "bottom_mid", "small", GREY),
  ];
}
