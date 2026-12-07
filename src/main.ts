import { device, httpStatus } from "@shared/device";
import { loadValues, type SettingsValues } from "@shared/settings";
import manifest from "./appmeta/manifest.json";
import { Crests } from "./crests";
import { dayKey, fetchLeague, wanted, type Match, type MatchEvent, type Phase } from "./espn";
import {
  blank, browseAuto, cardAlert, goalFlash, goalInfo, kickAlert, noMatches, phaseAlert, readMs, scoreboard, subAlert, W,
  CARD_TEXT_X, GREEN, RED, WHITE, YELLOW,
  type Clock,
} from "./frames";
import { MockSource } from "./mock";
import { Replay } from "./replay";
import { Screen, type Element } from "./screen";
import { Subs } from "./subs";
import { ascii, eventMinute, player } from "./text";

/** The name the app draws under; the device clears elements by this id. */
const APP = manifest.id;

/** How often the screen is recomputed: the live dot blinks and the middle alternates every 2 s. */
const TICK_MS = 1000;
/** Without a live match or a kick-off soon, the scoreboard is fetched this rarely. */
const IDLE_POLL_MS = 5 * 60_000;
/** Leagues followed at most: each costs a request and about 4 s of the Bar's time per refresh. */
const MAX_LEAGUES = 6;
/** A kick-off this close counts as soon. */
const SOON_MS = 15 * 60_000;
const MAX_BACKOFF_MS = 10 * 60_000;
/** Until the first scoreboard arrives, a failed fetch is tried again after this, doubling each time. */
const STARTUP_RETRY_MS = 5000;
/** While the Bar joins Wi-Fi, its status is read this often; ESPN is not asked until it is connected. */
const CONNECTING_RETRY_MS = 5000;
/** Without Wi-Fi, its status is read this rarely. */
const OFFLINE_RETRY_MS = 30_000;
/** Matches followed while several are live at once. */
const MAX_LIVE = 8;
/** Alerts waiting at most; more in one poll are dropped. */
const MAX_ALERTS = 10;
/** Seconds without wheel input before browsing gives up. */
const BROWSE_TIMEOUT_MS = 3000;
/** How often the Bar's time zone is read again, for daylight saving changes. */
const TIMEZONE_MS = 6 * 3600_000;

/** Packaged with the app, see tools/sounds.mjs. */
const SOUNDS = {
  goal: "sounds/goal.snd",
  red: "sounds/red.snd",
  sub: "sounds/sub.snd",
  yellow: "sounds/yellow.snd",
  start: "sounds/start.snd",
  pause: "sounds/pause.snd",
  end: "sounds/end.snd",
} as const;

type Sound = keyof typeof SOUNDS;

/** Events ESPN lists, one row each: "pen" is a shootout kick scored. */
type Kind = "goal" | "pen" | "red" | "sub" | "yellow";
/** A poll's events of one moment and match come out in this order. */
const KINDS: Kind[] = ["goal", "pen", "red", "sub", "yellow"];

/** What a change to each phase is called on screen. */
const PHASE_TITLE: Record<Phase, string> = {
  pre: "",
  "1h": "KICK-OFF",
  ht: "HALF-TIME",
  "2h": "2ND HALF",
  end90: "END OF 90'",
  et1: "EXTRA TIME",
  etht: "ET HALF-TIME",
  et2: "ET 2ND HALF",
  endet: "END OF ET",
  pens: "PENALTIES",
  ft: "FULL-TIME",
  delayed: "DELAYED",
  suspended: "SUSPENDED",
  abandoned: "ABANDONED",
  postponed: "POSTPONED",
  canceled: "CANCELLED",
};

/** Phases in which the ball is in play: a change to one comes before the poll's events, any other after. */
const PLAYING = new Set<Phase>(["1h", "2h", "et1", "et2", "pens"]);

interface Config {
  teams: string[];
  leagues: string[];
  days: number;
  max: number;
  rotateMs: number;
  pollMs: number;
  yellowAlerts: boolean;
  phaseAlerts: boolean;
  subs: boolean;
  sound: boolean;
  alertsOnly: boolean;
  demo: boolean;
  /** One day to show instead of today, YYYYMMDD. */
  date: string | null;
  replay: boolean;
  priority: number;
}

interface Alert {
  match: Match;
  kind: Kind | "phase";
  /** Indexes into the kind's rows: several for subs that share an alert, else one; none for a phase. */
  group: number[];
  /** For a phase alert, the phase the match was in at the poll before. */
  from?: Phase;
}

interface Step {
  frame: () => Element[];
  ms: number;
  /** The status LED blinks in this colour, on an alert's first frame. */
  led?: string;
}

const report = (err: unknown) => console.error(`match-tracker: ${err instanceof Error ? err.message : String(err)}`);

function list(value: unknown, fallback: string): string[] {
  const text = typeof value === "string" ? value : fallback;
  // Team names are compared as the Bar shows them, without accents.
  return ascii(text).split(",").map((s) => s.trim().toLowerCase()).filter((s) => s !== "");
}

function int(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function config(values: SettingsValues | null): Config {
  const v = values ?? {};
  const days = int(v.days, 0, 0, 7);
  // "all" is every league at once: a 700 KiB scoreboard, more than the heap holds.
  const leagues = list(v.leagues, "eng.1").filter((l) => l !== "all" && /^[a-z0-9._-]+$/.test(l)).slice(0, MAX_LEAGUES);
  const teams = list(v.teams, "");
  const demo = bool(v.demo, false);
  const date = typeof v.date === "string" ? v.date.trim() : "";
  // On with teams picked and off without, since each match on costs requests per poll, unless set.
  const subs = typeof v.subs === "string" ? v.subs.trim().toLowerCase() : "auto";
  return {
    teams,
    leagues: leagues.length > 0 ? leagues : ["eng.1"],
    days,
    max: int(v.max, days > 0 ? 5 : 3, 1, 5),
    rotateMs: int(v.rotate, 8, 3, 60) * 1000,
    pollMs: int(v.poll, 30, 15, 300) * 1000,
    yellowAlerts: bool(v.yellow_alerts, true),
    phaseAlerts: bool(v.phase_alerts, true),
    subs: subs === "on" || (subs !== "off" && (teams.length > 0 || demo)),
    sound: bool(v.sound, true),
    alertsOnly: bool(v.alerts_only, false),
    demo,
    date: /^\d{8}$/.test(date) ? date : null,
    replay: !demo && bool(v.replay, false),
    priority: int(v.priority, 50, 1, 100),
  };
}

/**
 * Live first, then the next kick-offs, then the most recently finished. While matches are live,
 * only they are kept, and those in `wasLive`, so a match that just ended stays one more poll for
 * its full time and last events to be announced.
 */
function pick(matches: Match[], limit: number, wasLive?: Set<string>): Match[] {
  const order = { in: 0, pre: 1, post: 2 };
  const sorted = matches.slice().sort((a, b) =>
    order[a.state] - order[b.state] || (a.state === "post" ? b.kickoff - a.kickoff : a.kickoff - b.kickoff));
  const live = sorted.filter((m) => m.state === "in" || wasLive?.has(m.id));
  return live.length > 0 ? live.slice(0, MAX_LIVE) : sorted.slice(0, limit);
}

/**
 * Rough wall-clock time of an event, so alerts from matches played at once come out in the order
 * they happened: kick-off plus minutes, plus a 15-minute break for second-half events.
 */
function eventTime(m: Match, label: string): number {
  const nums = label.match(/\d+(?=')/g) ?? [];
  const first = nums.length > 0 ? Number(nums[0]) : 0;
  const minute = nums.reduce((sum, n) => sum + Number(n), 0);
  return m.kickoff + (minute + (first > 45 ? 15 : 0)) * 60_000; // "45'+2'" is still the first half
}

function rowsOf(m: Match, kind: Kind): MatchEvent[] {
  return kind === "goal" ? m.goals : kind === "pen" ? m.shootout : kind === "red" ? m.reds : kind === "sub" ? m.subs : m.yellows;
}

/** "BAR 2-1 RMA", or "BAR v RMA" for a match that has not started. */
function matchLine(m: Match): string {
  if (m.state === "pre" || m.phase === "postponed" || m.phase === "canceled") return `${m.home.abbr} v ${m.away.abbr}`;
  return `${m.home.abbr} ${m.home.score ?? 0}-${m.away.score ?? 0} ${m.away.abbr}`;
}

/** The title of a change from `from` to the phase of `m`. */
function phaseTitle(m: Match, from: Phase): string {
  if (PLAYING.has(m.phase) && (from === "suspended" || from === "delayed")) {
    // A kick-off that was put back still counts as the kick-off.
    return m.phase === "1h" && from === "delayed" && eventMinute(m.clock) <= 1 ? "KICK-OFF" : "RESUMED";
  }
  if (m.phase === "ft" && m.home.pens !== null && m.away.pens !== null) return `FT  PENS ${m.home.pens}-${m.away.pens}`;
  if (m.phase === "ft" && m.period >= 3) return "FULL-TIME AET";
  return PHASE_TITLE[m.phase];
}

/** One long blast to start play, two to stop it, three at the end. */
function phaseSound(m: Match): Sound {
  if (PLAYING.has(m.phase)) return "start";
  return m.phase === "ft" || m.phase === "abandoned" ? "end" : "pause";
}

/** The yellow that went with a red (same player, same minute): ESPN lists both, and the red's alert covers it. */
function secondYellow(m: Match, yellow: MatchEvent): boolean {
  const who = player(yellow.label);
  return who !== "" && m.reds.some((c) =>
    c.team === yellow.team && player(c.label) === who && eventMinute(c.label) === eventMinute(yellow.label));
}

/**
 * One match's new events, sorted, as alerts: one team's subs within a minute of each other share
 * one, since teams usually make them in twos and threes. Never merged across a goal or card.
 */
function groupSubs(m: Match, events: { t: number; kind: Kind; index: number }[]): { t: number; alert: Alert }[] {
  const out: { t: number; alert: Alert }[] = [];
  for (const { t, kind, index } of events) {
    let target: { t: number; alert: Alert } | null = null;
    if (kind === "sub") {
      for (let i = out.length - 1; i >= 0 && out[i].alert.kind === "sub"; i--) {
        if (m.subs[out[i].alert.group[0]].team === m.subs[index].team && t - out[i].t <= 60_000) {
          target = out[i];
          break;
        }
      }
    }
    if (target) target.alert.group.push(index);
    else out.push({ t, alert: { match: m, kind, group: [index] } });
  }
  return out;
}

/** "A for B 84'", "C for D 84'" -> "A for B, C for D 84'" (minutes kept if they differ). */
function subLabel(labels: string[]): string {
  const minutes = labels.map((label) => label.slice(player(label).length).trim());
  if (minutes.every((minute) => minute === minutes[0])) return `${labels.map(player).join(", ")} ${minutes[0]}`.trim();
  return labels.join(", ");
}

/** "+04:00" / "-03:30" / "Z" at the end of an ISO timestamp -> ms. */
function zoneOffset(timestamp: string): number {
  const m = /([+-])(\d\d):?(\d\d)$/.exec(timestamp);
  if (!m) return 0;
  return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60_000;
}

type Link = "connected" | "connecting" | "offline";

/** The Bar's Wi-Fi as far as fetching goes; a Bar that cannot tell counts as connected and just backs off. */
async function wifiLink(): Promise<Link> {
  try {
    const { state } = await device.WifiStatusGet();
    if (state === "connecting" || state === "reconnecting") return "connecting";
    if (state === "disconnected" || state === "disconnecting") return "offline";
    return "connected";
  } catch {
    return "connected";
  }
}

/**
 * Entry point, called at the end of the file: the device runs this script from top to bottom and starts nothing by itself.
 *
 * While running, the app is kept alive by the redraw tick, the poll timer (or the poll in
 * flight), the alert timer while one plays, and the input listener. BACK with nothing to dismiss
 * releases all of them; a request already sent settles on its own.
 */
function main(): void {
  const screen = new Screen(APP);
  const crests = new Crests();
  const crest = (team: Match["home"]) => crests.get(team);
  const clock: Clock = { now: Date.now(), offset: 0 };
  let cfg: Config | null = null;
  let mock: MockSource | null = null;
  let replay: Replay | null = null;
  const subs = new Subs();

  let matches: Match[] = [];
  let loaded = false;
  let notice = "Loading...";
  /** Finished matches of earlier days, by "league/YYYYMMDD": they do not change. */
  const past = new Map<string, Match[]>();
  /** Today's followed matches per league, and when they were fetched. */
  const today = new Map<string, { at: number; matches: Match[] }>();
  /** Per kind, match id -> events already announced. */
  const seen: Record<Kind, Map<string, number>> = {
    goal: new Map(), pen: new Map(), red: new Map(), sub: new Map(), yellow: new Map(),
  };
  /** Match id -> its phase at the previous poll. */
  const lastPhase = new Map<string, Phase>();
  /** Match id -> substitutions in the previous poll. */
  const lastSubs = new Map<string, number>();
  let failures = 0;
  let zoneReadAt = -Infinity;
  let soundOn = true;

  const alerts: Alert[] = [];
  let steps: Step[] = [];
  let alertTimer: ReturnType<typeof setTimeout> | null = null;
  /** Match id of the last alert started; only meaningful while alertTimer is set. */
  let playing: string | null = null;

  /** Match id picked with the wheel; null = AUTO (rotate, or black with alerts only). */
  let chosen: string | null = null;
  /** While turning the wheel: index into [AUTO, ...matches]. */
  let browse: number | null = null;
  let browseUntil = 0;
  let rotation = 0;
  let rotatedAt = Date.now();

  let tick: ReturnType<typeof setInterval> | null = null;
  let pollTimer: ReturnType<typeof setTimeout> | null = null;
  let quitting = false;

  // ------------------------------------------------------------ drawing

  const frame = (): Element[] => {
    const now = clock.now;
    const options: (string | null)[] = [null, ...matches.map((m) => m.id)];
    if (browse !== null && (now > browseUntil || browse >= options.length)) {
      // Nothing picked: AUTO picks up from the match left on screen and holds it a full period.
      if (chosen === null && browse > 0 && browse < options.length) rotation = browse - 1;
      rotatedAt = now;
      browse = null;
    }
    if (browse !== null) {
      const id = options[browse];
      const m = matches.find((x) => x.id === id);
      return m ? scoreboard(m, crest, clock, { status: `${browse}/${matches.length}` }) : browseAuto(cfg?.alertsOnly ?? false);
    }
    const picked = matches.find((m) => m.id === chosen);
    if (picked) return scoreboard(picked, crest, clock);
    if (cfg?.alertsOnly && loaded) return blank();
    if (matches.length === 0) return noMatches(loaded && notice === "" ? "No matches" : notice);
    if (now - rotatedAt >= (cfg?.rotateMs ?? 8000) && matches.length > 1) {
      rotation++;
      rotatedAt = now;
    }
    return scoreboard(matches[rotation % matches.length], crest, clock);
  };

  const redraw = () => {
    if (quitting || alertTimer !== null) return;
    clock.now = Date.now();
    screen.show(frame());
  };

  // ------------------------------------------------------------ alerts

  const play = (sound: Sound) => {
    if (!cfg?.sound || !soundOn) return;
    void device.AudioPlay({ application_name: APP, path: SOUNDS[sound] }).catch((err: unknown) => {
      if (httpStatus(err) === 409) return; // A higher-priority app has the Bar: just skip this one.
      // A Bar without that sound, or without audio for apps: the scores carry on silently.
      soundOn = false;
      console.error(`match-tracker: sound disabled: ${err instanceof Error ? err.message : String(err)}`);
    });
  };

  /** The frames of one alert, or none for an alert that only marks the scoreboard. */
  const stepsFor = (a: Alert): Step[] => {
    const m = a.match;
    // Replays keep alerts short, so a match does not take too long.
    const quick = cfg?.replay ?? false;
    const out: Step[] = [];
    if (a.kind === "phase") {
      play(phaseSound(m));
      const elements = phaseAlert(phaseTitle(m, a.from ?? "pre"), matchLine(m));
      const ms = m.phase === "ft" ? (quick ? 3000 : 6000) : (quick ? 2000 : 4000);
      out.push({ frame: () => elements, ms, led: WHITE });
      return out;
    }
    const event = rowsOf(m, a.kind)[a.group[0]];
    const team = event.team === m.home.id ? m.home : m.away;
    // In AUTO alerts can come from any followed match, so the match goes first.
    const head = chosen !== m.id ? `${m.home.abbr}-${m.away.abbr}  ${team.abbr}` : team.abbr;
    if (a.kind === "pen") {
      play("goal");
      // The shootout score as of this kick: a poll can bring several, each shown in turn.
      const h = m.shootout.slice(0, a.group[0] + 1).filter((k) => k.team === m.home.id).length;
      const a2 = a.group[0] + 1 - h;
      const atKick: Match = {
        ...m,
        state: "in",
        phase: "pens",
        clock: `Pens ${h}-${a2}`,
        home: { ...m.home, pens: h },
        away: { ...m.away, pens: a2 },
      };
      // Only kicks scored are listed, all at 120': the minute says nothing.
      const taker = player(event.label) || "Scored";
      const elements = kickAlert(head, taker, team);
      out.push({ frame: () => elements, ms: Math.max(quick ? 1500 : 3000, readMs(`${head}  ${taker}`, W - CARD_TEXT_X)),
        led: `#${team.color}FF` });
      for (let k = 0; k < 2; k++) out.push({ frame: () => scoreboard(atKick, crest, clock, { codes: false }), ms: 1000 });
      return out;
    }
    if (a.kind === "goal") {
      play("goal");
      // The score as of this goal: a poll can bring several, each shown in turn.
      const h = m.goals.slice(0, a.group[0] + 1).filter((g) => g.team === m.home.id).length;
      const t = eventTime(m, event.label);
      const atGoal: Match = {
        ...m,
        home: { ...m.home, score: h },
        away: { ...m.away, score: a.group[0] + 1 - h },
        reds: m.reds.filter((c) => eventTime(m, c.label) <= t),
        yellows: m.yellows.filter((c) => eventTime(m, c.label) <= t),
      };
      const led = `#${team.color}FF`;
      const flashes = quick ? 3 : 4;
      for (let k = 0; k < flashes; k++) {
        out.push({ frame: () => goalFlash(team, true), ms: 350, led: k === 0 ? led : undefined },
          { frame: () => goalFlash(team, false), ms: 350 });
      }
      const info = goalInfo(head, event.label);
      out.push({ frame: () => info, ms: Math.max(quick ? 2500 : 6000, readMs(`${head}  ${event.label}`, W)) });
      // Then the scoreboard, so the new score is seen with both crests: team codes, then the score.
      for (let k = 0; k < 4; k++) {
        out.push({ frame: () => scoreboard(atGoal, crest, clock, { codes: k < 2 }), ms: 1000 });
      }
      return out;
    }
    if (a.kind === "sub") {
      play("sub");
      const who = subLabel(a.group.map((i) => m.subs[i].label));
      const elements = subAlert(head, who);
      const ms = Math.max(quick ? 2000 : 5000, readMs(`${head}  ${who}`, W - CARD_TEXT_X));
      out.push({ frame: () => elements, ms, led: GREEN });
      return out;
    }
    if (a.kind === "yellow" && !cfg?.yellowAlerts) return out; // just the mark on the scoreboard
    play(a.kind);
    const red = a.kind === "red";
    const color = red ? RED : YELLOW;
    const card = cardAlert(head, event.label, color);
    const blinks = red ? (quick ? 2 : 3) : (quick ? 1 : 2);
    for (let k = 0; k < blinks; k++) {
      out.push({ frame: () => card, ms: 350, led: k === 0 ? color : undefined }, { frame: blank, ms: 250 });
    }
    const hold = red ? (quick ? 2000 : 5000) : (quick ? 1500 : 3000);
    out.push({ frame: () => card, ms: Math.max(hold, readMs(`${head}  ${event.label}`, W - CARD_TEXT_X)) });
    return out;
  };

  const nextStep = () => {
    alertTimer = null;
    if (quitting) return;
    while (steps.length === 0 && alerts.length > 0) {
      const alert = alerts.shift() as Alert;
      playing = alert.match.id;
      steps = stepsFor(alert);
    }
    const step = steps.shift();
    if (!step) {
      redraw();
      return;
    }
    clock.now = Date.now();
    screen.show(step.frame(), step.led);
    alertTimer = setTimeout(nextStep, step.ms);
  };

  const stopAlerts = () => {
    if (alertTimer !== null) clearTimeout(alertTimer);
    alertTimer = null;
    alerts.length = 0;
    steps = [];
  };

  /** Picking a match drops what is queued or playing from the others. */
  const narrowAlerts = () => {
    if (chosen === null) return;
    const kept = alerts.filter((a) => a.match.id === chosen);
    alerts.length = 0;
    alerts.push(...kept);
    if (alertTimer !== null && playing !== chosen) {
      clearTimeout(alertTimer);
      steps = [];
      nextStep();
    }
  };

  /**
   * Queues what is new since the last poll, in the order it happened: from every match in AUTO,
   * else from the picked one. The others' events still count as seen, so going back to AUTO does
   * not play them late.
   */
  const announce = () => {
    if (chosen !== null && !matches.some((m) => m.id === chosen)) chosen = null; // no longer listed: back to AUTO
    const fresh: { t: number; order: number; alert: Alert }[] = [];
    for (const m of matches) {
      // New subs wait a poll while more keep arriving: ESPN may list a team's subs made together a
      // poll apart, and they should share one alert. Replays have them all up front.
      const grew = m.subs.length > (lastSubs.get(m.id) ?? m.subs.length);
      lastSubs.set(m.id, m.subs.length);
      const hold = grew && m.state === "in" && replay === null;
      const news: { t: number; kind: Kind; index: number; order: number }[] = [];
      const from = lastPhase.get(m.id);
      lastPhase.set(m.id, m.phase);
      // A goal ESPN takes back (VAR) can leave fewer than were announced.
      const goalsBefore = Math.min(seen.goal.get(m.id) ?? m.goals.length, m.goals.length);
      KINDS.forEach((kind, order) => {
        if (kind === "sub" && (!cfg?.subs || hold)) return;
        const rows = rowsOf(m, kind);
        const start = seen[kind].get(m.id) ?? rows.length; // first sight of a match: nothing is new
        for (let i = start; i < rows.length; i++) {
          if (kind === "yellow" && secondYellow(m, rows[i])) continue;
          news.push({ t: eventTime(m, rows[i].label), kind, index: i, order });
        }
      });
      news.sort((a, b) => a.t - b.t || a.order - b.order || a.index - b.index);
      const grouped = groupSubs(m, news);
      if (cfg?.phaseAlerts && from !== undefined && from !== m.phase && m.phase !== "pre") {
        // A phase that starts play comes before the poll's events, one that stops it after them.
        const now = eventTime(m, m.clock);
        const start = PLAYING.has(m.phase) && from !== "suspended" && from !== "delayed";
        const times = grouped.map((g) => g.t);
        const t = start ? Math.min(now, ...times) : Math.max(now, ...times);
        // One that comes first shows the score before this poll's goals, which are announced after it.
        const h = m.goals.slice(0, goalsBefore).filter((x) => x.team === m.home.id).length;
        const before: Match = { ...m, home: { ...m.home, score: h }, away: { ...m.away, score: goalsBefore - h } };
        const alert: Alert = { match: start ? before : m, kind: "phase", group: [], from };
        if (start) fresh.push({ t, order: -1, alert });
        grouped.forEach((g, order) => fresh.push({ t: g.t, order, alert: g.alert }));
        if (!start) fresh.push({ t, order: grouped.length, alert });
      } else {
        grouped.forEach((g, order) => fresh.push({ t: g.t, order, alert: g.alert }));
      }
      for (const kind of KINDS) {
        if (kind !== "sub" || !hold) seen[kind].set(m.id, rowsOf(m, kind).length);
      }
    }
    // Forget matches no longer followed, so the maps stay as small as the match list.
    for (const map of [...KINDS.map((kind) => seen[kind]), lastSubs, lastPhase]) {
      map.forEach((_, id) => {
        if (!matches.some((m) => m.id === id)) map.delete(id);
      });
    }
    fresh.sort((a, b) => a.t - b.t || a.order - b.order);
    for (const f of fresh) {
      if (alerts.length < MAX_ALERTS && (chosen === null || chosen === f.alert.match.id)) alerts.push(f.alert);
    }
    if (alerts.length > 0 && alertTimer === null && steps.length === 0) nextStep();
  };

  // ------------------------------------------------------------ data

  /** Every followed match of the leagues, for the set day or today plus the past days. */
  const gather = async (c: Config): Promise<Match[]> => {
    const now = Date.now();
    if (now - zoneReadAt > TIMEZONE_MS) {
      try {
        clock.offset = zoneOffset((await device.TimeGet()).timestamp);
        zoneReadAt = now;
      } catch (err) {
        report(err);
      }
    }
    const keep = (m: Match) => wanted(m, c.teams);
    const out: Match[] = [];
    const wantedKeys = new Set<string>();
    // One league that fails costs only its own matches; the poll fails only when every league did.
    let failed = 0;
    let lastError: unknown = null;
    for (const league of c.leagues) {
      try {
        await gatherLeague(c, league, now, keep, out, wantedKeys);
      } catch (err) {
        failed++;
        lastError = err;
        report(new Error(`${league}: ${err instanceof Error ? err.message : String(err)}`));
      }
    }
    if (failed === c.leagues.length) throw lastError;
    past.forEach((_, key) => {
      if (!wantedKeys.has(key)) past.delete(key);
    });
    // A match can be listed by two leagues (a cup tie and its league, say): keep the first.
    const ids = new Set<string>();
    return out.filter((m) => {
      if (ids.has(m.id)) return false;
      ids.add(m.id);
      return true;
    });
  };

  /**
   * Adds one league's matches to `out`. A failed fetch throws; what was fetched before it stays in
   * `out`, and a day already fetched stays cached, so it is not lost to the next poll.
   */
  const gatherLeague = async (
    c: Config,
    league: string,
    now: number,
    keep: (m: Match) => boolean,
    out: Match[],
    wantedKeys: Set<string>,
  ) => {
    if (c.date !== null) {
      // A single day: fetched once, like past days.
      const key = `${league}/${c.date}`;
      wantedKeys.add(key);
      let results = past.get(key);
      if (!results) {
        results = await fetchLeague(league, c.date, keep);
        past.set(key, results);
      }
      out.push(...results);
      return;
    }
    // Every past day is wanted even when a fetch fails part way, so its cache is not dropped.
    const keys: string[] = [];
    for (let n = 1; n <= c.days; n++) keys.push(`${league}/${dayKey(now - n * 86_400_000, clock.offset)}`);
    keys.forEach((key) => wantedKeys.add(key));
    // While a match is on, only leagues with one live or about to start are fetched each poll;
    // the others every IDLE_POLL_MS, as when nothing is on. Fetching and reading a scoreboard
    // keeps the Bar busy for about 4 s.
    let current = today.get(league);
    const active = current?.matches.some((m) => m.state === "in" || (m.state === "pre" && m.kickoff - now < SOON_MS));
    if (!current || active || now - current.at >= IDLE_POLL_MS * 0.9) {
      try {
        // One league at a time: each scoreboard's text is freed before the next is fetched.
        current = { at: now, matches: await fetchLeague(league, null, keep) };
        today.set(league, current);
      } catch (err) {
        // The last scoreboard stays on screen until a fetch succeeds.
        if (current) out.push(...current.matches);
        throw err;
      }
    }
    out.push(...current.matches);
    for (const key of keys) {
      let results = past.get(key);
      if (!results) {
        const day = key.slice(league.length + 1);
        results = pick((await fetchLeague(league, day, keep)).filter((m) => m.state === "post"), c.max);
        past.set(key, results);
      }
      out.push(...results);
    }
  };

  /** One failed lookup costs that match's subs for this poll, not the scores. */
  const withSubs = async (m: Match, all: boolean) => {
    try {
      m.subs = await subs.update(m, all);
    } catch (err) {
      report(err);
    }
  };

  const fetchAll = async (c: Config): Promise<Match[]> => {
    if (mock) return mock.matches();
    if (c.replay) {
      if (replay === null) {
        const done = (await gather(c)).filter((m) => m.state === "post");
        if (done.length === 0) return [];
        if (c.subs) await withSubs(done[0], true);
        replay = new Replay(done[0]);
      }
      return replay.matches();
    }
    // Matches live at the last poll: one that has ended since stays a poll more, for its full time.
    const wasLive = new Set(matches.filter((m) => m.state === "in").map((m) => m.id));
    const picked = pick(await gather(c), c.max, wasLive);
    if (c.subs) {
      for (const m of picked) await withSubs(m, false);
      subs.retain(picked.map((m) => m.id));
    }
    return picked;
  };

  const nextPollMs = (c: Config): number => {
    if (mock || c.replay) return 1000;
    const now = Date.now();
    const busy = matches.some((m) => m.state === "in" || (m.state === "pre" && m.kickoff - now < SOON_MS));
    return busy ? c.pollMs : Math.max(c.pollMs, IDLE_POLL_MS);
  };

  const poll = async (c: Config) => {
    pollTimer = null;
    // A replay waits for its alerts, or it would run on while they play.
    if (replay && alertTimer !== null) {
      pollTimer = setTimeout(() => void poll(c).catch(report), 1000);
      return;
    }
    let wait: number;
    try {
      matches = await fetchAll(c);
      if (quitting) return;
      if (c.replay && replay === null) {
        // Nothing to play back: the message stays until BACK.
        notice = "No replay match";
        redraw();
        return;
      }
      loaded = true;
      notice = "";
      failures = 0;
      announce();
      wait = nextPollMs(c);
    } catch (err) {
      if (quitting) return;
      report(err);
      const link = await wifiLink();
      if (quitting) return;
      if (link !== "connected") return waitForWifi(c, link);
      failures++;
      // Before the first scoreboard the network may still be coming up (DNS, DHCP): retry sooner.
      wait = Math.min((loaded ? c.pollMs : STARTUP_RETRY_MS) * 2 ** (failures - 1), MAX_BACKOFF_MS);
      if (!loaded) notice = "ESPN unavailable";
    }
    redraw();
    if (replay?.finished) return; // Played to full time: it stays on screen, with nothing left to fetch.
    // Jitter, so bars that lost ESPN together do not all return in the same second.
    pollTimer = setTimeout(() => void poll(c).catch(report), mock || c.replay ? wait : Math.round(wait * (0.9 + Math.random() * 0.2)));
  };

  /** Without Wi-Fi only its status is read, cheaply and locally; ESPN is asked again once it connects. */
  const waitForWifi = (c: Config, link: Link) => {
    failures = 0; // Back online, a failure starts the backoff over.
    notice = link === "connecting" ? "Connecting..." : "No Wi-Fi";
    redraw();
    pollTimer = setTimeout(
      () => {
        pollTimer = null;
        void wifiLink()
          .then((next) => {
            if (quitting) return;
            if (next === "connected") return poll(c);
            waitForWifi(c, next);
          })
          .catch(report);
      },
      link === "connecting" ? CONNECTING_RETRY_MS : OFFLINE_RETRY_MS,
    );
  };

  const start = async () => {
    const c = config(await loadValues(APP));
    if (quitting) return;
    cfg = c;
    screen.priority = c.priority;
    if (c.demo) mock = new MockSource();
    await poll(c);
  };

  // ------------------------------------------------------------ input and quitting

  const quit = () => {
    quitting = true;
    if (tick !== null) clearInterval(tick);
    tick = null;
    if (pollTimer !== null) clearTimeout(pollTimer);
    pollTimer = null;
    stopAlerts();
    crests.stop();
    subs.stop();
    void screen.close().catch(report);
    // Not detached from inside the handler itself: with nothing else left the unbind stops the app on the spot, while this handler is still running.
    setTimeout(unbind, 0);
  };

  const unbind = listen("input", (event) => {
    if (quitting) return;
    const options: (string | null)[] = [null, ...matches.map((m) => m.id)];
    if (event.key === "encoder") {
      // The wheel browses AUTO plus each match; the first touch starts from what is showing.
      if (browse === null) browse = Math.max(0, options.indexOf(chosen));
      browse = (browse + event.delta + options.length) % options.length;
      browseUntil = Date.now() + BROWSE_TIMEOUT_MS;
    } else if (event.action !== "short") {
      return;
    } else if (event.key === "back") {
      // BACK dismisses alerts, then browsing; with neither, it leaves the app.
      if (alertTimer !== null) stopAlerts();
      else if (browse !== null) browse = null;
      else return quit();
    } else if (event.key === "ok") {
      if (browse === null) {
        browse = Math.max(0, options.indexOf(chosen));
      } else {
        chosen = options[browse] ?? null;
        browse = null;
        narrowAlerts();
      }
      browseUntil = Date.now() + BROWSE_TIMEOUT_MS;
    } else {
      return;
    }
    redraw();
  });

  tick = setInterval(redraw, TICK_MS);
  redraw();
  void start().catch((err: unknown) => {
    report(err);
    notice = "Error, see log";
    redraw();
  });
}

main();
