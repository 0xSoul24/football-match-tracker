/**
 * Matches from ESPN's unofficial soccer scoreboard API (no key needed), reduced to what the screen
 * shows. Use is subject to ESPN's Terms of Use: see "ESPN's API" in DEVELOPMENT.md.
 *
 * Google's own score cards have no public API, so ESPN is the practical equivalent. The scoreboard
 * has goals and cards; substitutions come from elsewhere, see `src/subs.ts`.
 */

import { forEachElement } from "./scan";
import { ascii } from "./text";

/**
 * At most this many matches per scoreboard, about 14 KiB of text each. The body and its text are
 * both in the app heap while it is read, and running out of heap restarts the whole Bar, so the
 * size has to be bounded; ESPN has no paging, only `limit`. Ten is a full Champions League night.
 */
const MAX_EVENTS = 10;
const SCOREBOARD = `https://site.web.api.espn.com/apis/site/v2/sports/soccer/{league}/scoreboard?limit=${MAX_EVENTS}`;
/** Gives up on a request after this long; its body is then dropped when it arrives. */
const TIMEOUT_MS = 20_000;

export interface Team {
  id: string;
  abbr: string;
  name: string;
  /** Hex without '#'. */
  color: string;
  alt: string;
  logo: string | null;
  score: number | null;
}

/** A goal, card or substitution: the team it counts for and "scorer 23'". */
export interface MatchEvent {
  team: string;
  label: string;
}

export type MatchState = "pre" | "in" | "post";

export interface Match {
  id: string;
  home: Team;
  away: Team;
  state: MatchState;
  /** "67'", "HT", "FT", ... */
  clock: string;
  /** Kick-off, in ms since the epoch. */
  kickoff: number;
  /** ESPN's slug for the league it was fetched from; "" for demo matches. */
  league: string;
  goals: MatchEvent[];
  reds: MatchEvent[];
  yellows: MatchEvent[];
  subs: MatchEvent[];
}

/** Whether `m` involves one of `teams` (abbreviations or parts of names); every match when empty. */
export function wanted(m: Match, teams: string[]): boolean {
  if (teams.length === 0) return true;
  const keys = [m.home.abbr, m.home.name, m.away.abbr, m.away.name].map((k) => k.toLowerCase());
  return teams.some((t) => keys.some((k) => k.includes(t)));
}

/** "YYYYMMDD" for a day, in UTC shifted by `offsetMs` (the Bar's time zone). */
export function dayKey(ms: number, offsetMs: number): string {
  const d = new Date(ms + offsetMs);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
}

/**
 * One league's matches for `day` (YYYYMMDD; today when omitted) that `keep` accepts. Throws on a
 * failed request.
 */
export async function fetchLeague(league: string, day: string | null, keep: (m: Match) => boolean): Promise<Match[]> {
  let url = SCOREBOARD.replace("{league}", encodeURIComponent(league));
  if (day !== null) url += `&dates=${day}`;
  const text = await fetchText(url);
  const out: Match[] = [];
  forEachElement(text, "events", (event) => {
    const m = parseEvent(event as EspnEvent, league);
    if (m !== null && keep(m)) out.push(m);
  });
  return out;
}

/** The body of `url` as text; rejects on a status other than 200 or after TIMEOUT_MS. */
export function fetchText(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      reject(new Error("timed out"));
    }, TIMEOUT_MS);
    // text() rather than a body reader: the firmware reboots the Bar if the app quits while a
    // reader's read() is pending, while a pending text() is safe to leave.
    fetch(url)
      .then((response) => {
        if (late) {
          response.text().catch(() => {});
          return;
        }
        if (response.status !== 200) {
          response.text().catch(() => {});
          throw new Error(`HTTP ${response.status}`);
        }
        return response.text().then((text) => {
          clearTimeout(timer);
          resolve(text);
        });
      })
      .catch((err: unknown) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

// ------------------------------------------------------------------ ESPN's shapes, as far as read

interface EspnTeam {
  id?: string | number;
  abbreviation?: string;
  displayName?: string;
  color?: string;
  alternateColor?: string;
  logo?: string;
}

interface EspnCompetitor {
  homeAway?: string;
  score?: string;
  team?: EspnTeam;
}

interface EspnDetail {
  scoringPlay?: boolean;
  redCard?: boolean;
  yellowCard?: boolean;
  clock?: { displayValue?: string };
  team?: { id?: string | number };
  athletesInvolved?: { shortName?: string }[];
}

interface EspnEvent {
  id?: string;
  date?: string;
  status?: { displayClock?: string; type?: { state?: string; name?: string; shortDetail?: string } };
  competitions?: { competitors?: EspnCompetitor[]; details?: EspnDetail[] }[];
}

function parseTeam(c: EspnCompetitor): Team | null {
  const t = c.team;
  if (!t || t.id === undefined) return null;
  const name = ascii(t.displayName ?? "");
  return {
    id: String(t.id),
    abbr: ascii(t.abbreviation || name.slice(0, 3).toUpperCase()),
    name,
    color: hex6(t.color, "FFFFFF"),
    alt: hex6(t.alternateColor, "000000"),
    logo: t.logo ?? null,
    score: c.score !== undefined && /^\d+$/.test(c.score) ? Number(c.score) : null,
  };
}

function hex6(value: string | undefined, fallback: string): string {
  return value && /^[0-9a-fA-F]{6}/.test(value) ? value.slice(0, 6).toUpperCase() : fallback;
}

function parseEvent(e: EspnEvent, league: string): Match | null {
  const comp = e.competitions?.[0];
  const st = e.status?.type;
  const state = st?.state;
  if (!comp || !e.id || (state !== "pre" && state !== "in" && state !== "post")) return null;
  let home: Team | null = null;
  let away: Team | null = null;
  for (const c of comp.competitors ?? []) {
    if (c.homeAway === "home") home = parseTeam(c);
    else if (c.homeAway === "away") away = parseTeam(c);
  }
  if (home === null || away === null) return null;
  let clock = e.status?.displayClock ?? "";
  if (state === "post") clock = ascii(st?.shortDetail || "FT");
  else if (st?.name === "STATUS_HALFTIME") clock = "HT";
  const goals: MatchEvent[] = [];
  const reds: MatchEvent[] = [];
  const yellows: MatchEvent[] = [];
  for (const det of comp.details ?? []) {
    const who = det.athletesInvolved?.[0]?.shortName ?? "";
    const event = { team: String(det.team?.id ?? ""), label: ascii(`${who} ${det.clock?.displayValue ?? ""}`).trim() };
    if (det.scoringPlay) goals.push(event);
    else if (det.redCard) reds.push(event); // a second yellow comes as the first yellow plus a red
    else if (det.yellowCard) yellows.push(event);
  }
  return {
    id: e.id,
    home,
    away,
    state,
    clock: ascii(clock).trim() || (state === "in" ? "LIVE" : "-"),
    kickoff: parseDate(e.date ?? ""),
    league,
    goals,
    reds,
    yellows,
    subs: [],
  };
}

/** "2026-10-31T12:30Z" (ESPN leaves out the seconds, which not every Date.parse accepts) -> ms, or 0. */
function parseDate(text: string): number {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d))?/.exec(text);
  if (!m) return 0;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0));
}
