import { device } from "@shared/device";
import { loadValues, type SettingsValues } from "@shared/settings";
import manifest from "./appmeta/manifest.json";
import { Crests } from "./crests";
import { dayKey, fetchLeague, wanted, type Match } from "./espn";
import {
  blank, browseAuto, cardAlert, goalFlash, goalInfo, noMatches, readMs, scoreboard, W, CARD_TEXT_X, RED, YELLOW,
  type Clock,
} from "./frames";
import { MockSource } from "./mock";
import { Screen, type Element } from "./screen";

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
/** Without Wi-Fi, check back this rarely. */
const OFFLINE_RETRY_MS = 60_000;
/** Matches followed while several are live at once. */
const MAX_LIVE = 8;
/** Alerts waiting at most; more in one poll are dropped. */
const MAX_ALERTS = 10;
/** Seconds without wheel input before browsing gives up. */
const BROWSE_TIMEOUT_MS = 8000;
/** How often the Bar's time zone is read again, for daylight saving changes. */
const TIMEZONE_MS = 6 * 3600_000;

/** Stock sounds of the Bar, in /ext/apps_assets/shared/sounds: the API wants the `shared/` path. */
const SOUNDS = {
  goal: "shared/sounds/calendar_event_starts.snd",
  red: "shared/sounds/calendar_reminder_ends.snd",
  yellow: "shared/sounds/volume_change.snd",
} as const;

type Kind = "goal" | "red" | "yellow";

interface Config {
  teams: string[];
  leagues: string[];
  days: number;
  max: number;
  rotateMs: number;
  pollMs: number;
  yellowAlerts: boolean;
  sound: boolean;
  alertsOnly: boolean;
  demo: boolean;
}

interface Alert {
  match: Match;
  kind: Kind;
  index: number;
  /** In AUTO alerts can come from any followed match, so the match goes first. */
  auto: boolean;
}

interface Step {
  frame: () => Element[];
  ms: number;
}

const report = (err: unknown) => console.error(`match-tracker: ${err instanceof Error ? err.message : String(err)}`);

function list(value: unknown, fallback: string): string[] {
  const text = typeof value === "string" ? value : fallback;
  return text.split(",").map((s) => s.trim().toLowerCase()).filter((s) => s !== "");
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
  return {
    teams: list(v.teams, ""),
    leagues: leagues.length > 0 ? leagues : ["eng.1"],
    days,
    max: int(v.max, days > 0 ? 5 : 3, 1, 5),
    rotateMs: int(v.rotate, 8, 3, 60) * 1000,
    pollMs: int(v.poll, 30, 15, 300) * 1000,
    yellowAlerts: bool(v.yellow_alerts, true),
    sound: bool(v.sound, true),
    alertsOnly: bool(v.alerts_only, false),
    demo: bool(v.demo, false),
  };
}

/** Live first, then the next kick-offs, then the most recently finished. */
function pick(matches: Match[], limit: number): Match[] {
  const order = { in: 0, pre: 1, post: 2 };
  const sorted = matches.slice().sort((a, b) =>
    order[a.state] - order[b.state] || (a.state === "post" ? b.kickoff - a.kickoff : a.kickoff - b.kickoff));
  const live = sorted.filter((m) => m.state === "in");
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

/** "+04:00" / "-03:30" / "Z" at the end of an ISO timestamp -> ms. */
function zoneOffset(timestamp: string): number {
  const m = /([+-])(\d\d):?(\d\d)$/.exec(timestamp);
  if (!m) return 0;
  return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60_000;
}

async function wifiConnected(): Promise<boolean> {
  try {
    const status = await device.WifiStatusGet();
    return status.state === undefined || status.state === "connected";
  } catch {
    return true;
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

  let matches: Match[] = [];
  let loaded = false;
  let notice = "Loading...";
  /** Finished matches of earlier days, by "league/YYYYMMDD": they do not change. */
  const past = new Map<string, Match[]>();
  /** Today's followed matches per league, and when they were fetched. */
  const today = new Map<string, { at: number; matches: Match[] }>();
  /** Per kind, match id -> events already announced. */
  const seen: Record<Kind, Map<string, number>> = { goal: new Map(), red: new Map(), yellow: new Map() };
  let failures = 0;
  let zoneReadAt = -Infinity;
  let soundOn = true;

  const alerts: Alert[] = [];
  let steps: Step[] = [];
  let alertTimer: ReturnType<typeof setTimeout> | null = null;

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
    if (browse !== null && (now > browseUntil || browse >= options.length)) browse = null;
    if (chosen !== null && !matches.some((m) => m.id === chosen)) chosen = null; // no longer listed: back to AUTO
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

  const play = (kind: Kind) => {
    if (!cfg?.sound || !soundOn) return;
    void device.AudioPlay({ application_name: APP, stock_path: SOUNDS[kind] }).catch((err: unknown) => {
      // A Bar without that sound, or without audio for apps: the scores carry on silently.
      soundOn = false;
      console.error(`match-tracker: sound disabled: ${err instanceof Error ? err.message : String(err)}`);
    });
  };

  /** The frames of one alert, or none for an alert that only marks the scoreboard. */
  const stepsFor = (a: Alert): Step[] => {
    const m = a.match;
    const rows = a.kind === "goal" ? m.goals : a.kind === "red" ? m.reds : m.yellows;
    const event = rows[a.index];
    const team = event.team === m.home.id ? m.home : m.away;
    const head = a.auto ? `${m.home.abbr}-${m.away.abbr}  ${team.abbr}` : team.abbr;
    const out: Step[] = [];
    if (a.kind === "goal") {
      play("goal");
      // The score as of this goal: a poll can bring several, each shown in turn.
      const h = m.goals.slice(0, a.index + 1).filter((g) => g.team === m.home.id).length;
      const t = eventTime(m, event.label);
      const atGoal: Match = {
        ...m,
        home: { ...m.home, score: h },
        away: { ...m.away, score: a.index + 1 - h },
        reds: m.reds.filter((c) => eventTime(m, c.label) <= t),
        yellows: m.yellows.filter((c) => eventTime(m, c.label) <= t),
      };
      for (let k = 0; k < 4; k++) {
        out.push({ frame: () => goalFlash(team, true), ms: 350 }, { frame: () => goalFlash(team, false), ms: 350 });
      }
      const info = goalInfo(head, event.label);
      out.push({ frame: () => info, ms: Math.max(6000, readMs(`${head}  ${event.label}`, W)) });
      // Then the scoreboard, so the new score is seen with both crests: team codes, then the score.
      for (let k = 0; k < 4; k++) {
        out.push({ frame: () => scoreboard(atGoal, crest, clock, { codes: k < 2 }), ms: 1000 });
      }
      return out;
    }
    if (a.kind === "yellow" && !cfg?.yellowAlerts) return out; // just the mark on the scoreboard
    play(a.kind);
    const color = a.kind === "red" ? RED : YELLOW;
    const card = cardAlert(head, event.label, color);
    const blinks = a.kind === "red" ? 3 : 2;
    for (let k = 0; k < blinks; k++) out.push({ frame: () => card, ms: 350 }, { frame: blank, ms: 250 });
    const hold = a.kind === "red" ? 5000 : 3000;
    out.push({ frame: () => card, ms: Math.max(hold, readMs(`${head}  ${event.label}`, W - CARD_TEXT_X)) });
    return out;
  };

  const nextStep = () => {
    alertTimer = null;
    if (quitting) return;
    while (steps.length === 0 && alerts.length > 0) steps = stepsFor(alerts.shift() as Alert);
    const step = steps.shift();
    if (!step) {
      redraw();
      return;
    }
    clock.now = Date.now();
    screen.show(step.frame());
    alertTimer = setTimeout(nextStep, step.ms);
  };

  const stopAlerts = () => {
    if (alertTimer !== null) clearTimeout(alertTimer);
    alertTimer = null;
    alerts.length = 0;
    steps = [];
  };

  /** Queues what is new since the last poll, from every match, in the order it happened. */
  const announce = () => {
    const fresh: { t: number; order: number; alert: Alert }[] = [];
    const kinds: Kind[] = ["goal", "red", "yellow"];
    for (const m of matches) {
      kinds.forEach((kind, order) => {
        const rows = kind === "goal" ? m.goals : kind === "red" ? m.reds : m.yellows;
        const start = seen[kind].get(m.id) ?? rows.length; // first sight of a match: nothing is new
        for (let i = start; i < rows.length; i++) {
          fresh.push({ t: eventTime(m, rows[i].label), order, alert: { match: m, kind, index: i, auto: chosen !== m.id } });
        }
        seen[kind].set(m.id, rows.length);
      });
    }
    // Forget matches no longer followed, so the maps stay as small as the match list.
    for (const kind of kinds) {
      seen[kind].forEach((_, id) => {
        if (!matches.some((m) => m.id === id)) seen[kind].delete(id);
      });
    }
    fresh.sort((a, b) => a.t - b.t || a.order - b.order);
    for (const f of fresh) {
      if (alerts.length < MAX_ALERTS) alerts.push(f.alert);
    }
    if (alerts.length > 0 && alertTimer === null && steps.length === 0) nextStep();
  };

  // ------------------------------------------------------------ data

  const fetchAll = async (c: Config): Promise<Match[]> => {
    if (mock) return mock.matches();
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
    for (const league of c.leagues) {
      // While a match is on, only leagues with one live or about to start are fetched each poll;
      // the others every IDLE_POLL_MS, as when nothing is on. Fetching and reading a scoreboard
      // keeps the Bar busy for about 4 s.
      let current = today.get(league);
      const active = current?.matches.some((m) => m.state === "in" || (m.state === "pre" && m.kickoff - now < SOON_MS));
      if (!current || active || now - current.at >= IDLE_POLL_MS * 0.9) {
        // One league at a time: each scoreboard's text is freed before the next is fetched.
        current = { at: now, matches: await fetchLeague(league, null, keep) };
        today.set(league, current);
      }
      out.push(...current.matches);
      for (let n = 1; n <= c.days; n++) {
        const key = `${league}/${dayKey(now - n * 86_400_000, clock.offset)}`;
        wantedKeys.add(key);
        let results = past.get(key);
        if (!results) {
          const day = key.slice(league.length + 1);
          results = pick((await fetchLeague(league, day, keep)).filter((m) => m.state === "post"), c.max);
          past.set(key, results);
        }
        out.push(...results);
      }
    }
    past.forEach((_, key) => {
      if (!wantedKeys.has(key)) past.delete(key);
    });
    // A match can be listed by two leagues (a cup tie and its league, say): keep the first.
    const ids = new Set<string>();
    const unique = out.filter((m) => {
      if (ids.has(m.id)) return false;
      ids.add(m.id);
      return true;
    });
    return pick(unique, c.max);
  };

  const nextPollMs = (c: Config): number => {
    if (mock) return 1000;
    const now = Date.now();
    const busy = matches.some((m) => m.state === "in" || (m.state === "pre" && m.kickoff - now < SOON_MS));
    return busy ? c.pollMs : Math.max(c.pollMs, IDLE_POLL_MS);
  };

  const poll = async (c: Config) => {
    pollTimer = null;
    let wait: number;
    try {
      matches = await fetchAll(c);
      if (quitting) return;
      loaded = true;
      notice = "";
      failures = 0;
      announce();
      wait = nextPollMs(c);
    } catch (err) {
      if (quitting) return;
      report(err);
      failures++;
      wait = Math.min(c.pollMs * 2 ** failures, MAX_BACKOFF_MS);
      if (!(await wifiConnected())) {
        notice = "No Wi-Fi";
        wait = OFFLINE_RETRY_MS;
      } else if (!loaded) {
        notice = "ESPN unavailable";
      }
      if (quitting) return;
    }
    redraw();
    // Jitter, so bars that lost ESPN together do not all return in the same second.
    pollTimer = setTimeout(() => void poll(c).catch(report), mock ? wait : Math.round(wait * (0.9 + Math.random() * 0.2)));
  };

  const start = async () => {
    const c = config(await loadValues(APP));
    if (quitting) return;
    cfg = c;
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
