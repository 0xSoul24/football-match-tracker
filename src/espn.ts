/**
 * Matches from ESPN's unofficial soccer scoreboard API (no key needed), reduced to what the screen
 * shows. Use is subject to ESPN's Terms of Use: see "ESPN's API" in DEVELOPMENT.md.
 *
 * Google's own score cards have no public API, so ESPN is the practical equivalent. The scoreboard
 * has goals, cards, shootout kicks and the match phase; substitutions come from elsewhere, see
 * `src/subs.ts`.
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
  /** Penalties scored in a shootout; null without one. */
  pens: number | null;
}

/**
 * A goal, card, shootout kick or substitution: the team it counts for and "scorer 23'". Goals carry
 * how they were scored when ESPN says: "L. Messi (pen) 23'", "A. Rudiger (OG) 87'" (an own goal
 * counts for the other team).
 */
export interface MatchEvent {
  team: string;
  label: string;
}

export type MatchState = "pre" | "in" | "post";

/**
 * Where a match stands, from ESPN's status: the halves, the breaks, extra time, the shootout, and
 * the ways a match stops early or does not start.
 */
export type Phase =
  | "pre" | "1h" | "ht" | "2h" | "end90" | "et1" | "etht" | "et2" | "endet" | "pens" | "ft"
  | "delayed" | "suspended" | "abandoned" | "postponed" | "canceled";

export interface Match {
  id: string;
  home: Team;
  away: Team;
  state: MatchState;
  phase: Phase;
  /** ESPN's period: 1 and 2 the halves, 3 and 4 extra time, 5 the shootout. */
  period: number;
  /** "67'", "HT", "Pens 4-2", "FT", ... */
  clock: string;
  /** Kick-off, in ms since the epoch. */
  kickoff: number;
  /** ESPN's slug for the league it was fetched from; "" for demo matches. */
  league: string;
  /** Goals in play, not the shootout's. */
  goals: MatchEvent[];
  /** Penalties scored in a shootout, in order; ESPN does not list the missed ones. */
  shootout: MatchEvent[];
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
  shootoutScore?: number | string;
  team?: EspnTeam;
}

interface EspnDetail {
  type?: { text?: string };
  scoringPlay?: boolean;
  penaltyKick?: boolean;
  ownGoal?: boolean;
  shootout?: boolean;
  redCard?: boolean;
  yellowCard?: boolean;
  clock?: { displayValue?: string };
  team?: { id?: string | number };
  athletesInvolved?: { shortName?: string }[];
}

interface EspnEvent {
  id?: string;
  date?: string;
  status?: { displayClock?: string; period?: number; type?: { state?: string; name?: string; shortDetail?: string } };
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
    pens: c.shootoutScore !== undefined && /^\d+$/.test(String(c.shootoutScore)) ? Number(c.shootoutScore) : null,
  };
}

function hex6(value: string | undefined, fallback: string): string {
  return value && /^[0-9a-fA-F]{6}/.test(value) ? value.slice(0, 6).toUpperCase() : fallback;
}

/**
 * The phase from ESPN's status name, or its period where the name is one not known here. The names
 * of the interruptions are matched loosely, since ESPN spells them more than one way.
 */
function phaseOf(name: string, state: MatchState, period: number): Phase {
  const n = name.toUpperCase();
  if (n.includes("POSTPONED")) return "postponed";
  if (n.includes("CANCEL")) return "canceled";
  if (n.includes("ABANDON")) return "abandoned";
  if (n.includes("SUSPEND")) return "suspended";
  if (n.includes("DELAY")) return "delayed";
  if (state === "pre") return "pre";
  if (state === "post") return "ft";
  if (n.includes("SHOOTOUT") || period >= 5) return "pens";
  if (n.includes("HALFTIME")) return n.includes("_ET") || n.includes("EXTRA") || period >= 3 ? "etht" : "ht";
  if (n.includes("END_OF_REG")) return "end90";
  if (n.includes("END_OF_EXTRA")) return "endet";
  if (n.includes("END_PERIOD")) return period <= 1 ? "ht" : period === 2 ? "end90" : period === 3 ? "etht" : "endet";
  if (period === 4 || (n.includes("SECOND") && (n.includes("EXTRA") || n.includes("OVERTIME")))) return "et2";
  if (period === 3 || n.includes("EXTRA") || n.includes("OVERTIME")) return "et1";
  return period === 2 ? "2h" : "1h";
}

/** The minute / result line for phases that have their own; null keeps ESPN's clock. */
const PHASE_CLOCK: Partial<Record<Phase, string>> = {
  ht: "HT",
  etht: "ET HT",
  end90: "End 90'",
  endet: "End ET",
  delayed: "Delayed",
  suspended: "Susp.",
  abandoned: "Abd.",
  postponed: "Postponed",
  canceled: "Canceled",
};

/** "pen", "OG", "header", "free-kick", "volley", or "" for a plain goal. */
function goalKind(det: EspnDetail): string {
  if (det.ownGoal) return "OG";
  if (det.penaltyKick) return "pen";
  const m = /^Goal - (.+)$/.exec(det.type?.text ?? "");
  return m ? ascii(m[1]).trim().toLowerCase() : "";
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
  const period = e.status?.period ?? 0;
  const phase = phaseOf(st?.name ?? "", state, period);
  const goals: MatchEvent[] = [];
  const shootout: MatchEvent[] = [];
  const reds: MatchEvent[] = [];
  const yellows: MatchEvent[] = [];
  for (const det of comp.details ?? []) {
    const team = String(det.team?.id ?? "");
    const who = det.athletesInvolved?.[0]?.shortName ?? "";
    const minute = det.clock?.displayValue ?? "";
    if (det.shootout) {
      // Only the kicks scored are listed, all at "120'".
      if (det.scoringPlay) shootout.push({ team, label: ascii(`${who} ${minute}`).trim() });
      continue;
    }
    const kind = det.scoringPlay ? goalKind(det) : "";
    const event = { team, label: ascii(`${who}${kind ? ` (${kind})` : ""} ${minute}`).trim() };
    if (det.scoringPlay) goals.push(event);
    else if (det.redCard) reds.push(event); // a second yellow comes as the first yellow plus a red
    else if (det.yellowCard) yellows.push(event);
  }
  if (phase === "pens" || shootout.length > 0 || (state === "post" && period >= 5)) {
    // ESPN's shootout score, or the kicks it lists where it gives none.
    home.pens ??= shootout.filter((k) => k.team === (home as Team).id).length;
    away.pens ??= shootout.length - home.pens;
  } else {
    home.pens = null;
    away.pens = null;
  }
  let clock = e.status?.displayClock ?? "";
  if (PHASE_CLOCK[phase] !== undefined) clock = PHASE_CLOCK[phase];
  else if (phase === "pens") clock = `Pens ${home.pens}-${away.pens}`;
  else if (state === "post") clock = ascii(st?.shortDetail || "FT");
  return {
    id: e.id,
    home,
    away,
    state,
    phase,
    period,
    clock: ascii(clock).trim() || (state === "in" ? "LIVE" : "-"),
    kickoff: parseDate(e.date ?? ""),
    league,
    goals,
    shootout,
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
