/**
 * Plays a finished match back from its event times: two ticks before kick-off, then ten match
 * minutes per tick, with every goal, card and sub, then extra time and the shootout if it had them,
 * then full time. Half-time (45') and extra-time half-time (105') get a tick of their own, or the
 * ten-minute steps would skip them and their alerts.
 */

import type { Match, MatchEvent, MatchState, Phase } from "./espn";
import { eventMinute } from "./text";

const SPEED = 10;
const PRE_TICKS = 2;
const FULL_TIME = 95;
/** For a match that went to extra time: 100' and 110' in its halves, the shootout at 120'. */
const FULL_TIME_ET = 130;

/**
 * At half-time: everything of the first half, stoppage time included ("45'+2" sums to 47), but
 * not the subs made at the break (45'), which come with the second half as they would live.
 */
function inFirstHalf(label: string, sub: boolean): boolean {
  const base = Number(label.match(/\d+(?=')/)?.[0] ?? 0);
  return base < 45 || (base === 45 && (!sub || label.includes("+")));
}

export class Replay {
  private tick = 0;
  private readonly match: Match;

  constructor(match: Match) {
    this.match = match;
  }

  /** -20, -10, 0, 10 ... 40, 45 (HT), 50 ... 100, 105 (ET HT), 110, 120, 130. */
  private get minute(): number {
    const t = this.tick - PRE_TICKS - 1;
    if (t <= 4) return t * SPEED;
    if (t === 5) return 45;
    const m = (t - 1) * SPEED;
    if (m <= 100) return m;
    return m === 110 ? 105 : m - SPEED;
  }

  private get end(): number {
    return this.match.period >= 3 ? FULL_TIME_ET : FULL_TIME;
  }

  /** Whether the last tick reached full time: there is nothing more to play. */
  get finished(): boolean {
    return this.minute >= this.end;
  }

  /** The match as of the next tick. */
  matches(): Match[] {
    this.tick++;
    const m = this.match;
    const minute = this.minute;
    const upTo = (events: MatchEvent[], sub = false) =>
      events.filter((e) => (minute === 45 ? inFirstHalf(e.label, sub) : eventMinute(e.label) <= minute));
    const goals = upTo(m.goals);
    const homeGoals = goals.filter((g) => g.team === m.home.id).length;
    const kicks = upTo(m.shootout);
    const homePens = kicks.filter((k) => k.team === m.home.id).length;
    const shootout = m.home.pens !== null && minute >= 120;
    let state: MatchState = "in";
    let phase: Phase = "1h";
    let clock = `${minute}'`;
    if (minute < 0) [state, phase, clock] = ["pre", "pre", ""];
    else if (minute >= this.end) [state, phase, clock] = ["post", m.phase, m.clock];
    else if (minute < 45) phase = "1h";
    else if (minute < 50) [phase, clock] = ["ht", "HT"];
    else if (minute < 95) phase = "2h";
    else if (minute < 105) phase = "et1";
    else if (minute === 105) [phase, clock] = ["etht", "ET HT"];
    else if (!shootout) phase = "et2";
    else [phase, clock] = ["pens", `Pens ${homePens}-${kicks.length - homePens}`];
    const pens = (n: number) => (shootout ? n : null);
    return [{
      ...m,
      home: { ...m.home, score: homeGoals, pens: state === "post" ? m.home.pens : pens(homePens) },
      away: { ...m.away, score: goals.length - homeGoals, pens: state === "post" ? m.away.pens : pens(kicks.length - homePens) },
      state,
      phase,
      period: phase === "pens" ? 5 : phase === "et1" || phase === "etht" ? 3 : phase === "et2" ? 4 : phase === "1h" || phase === "ht" ? 1 : 2,
      clock,
      goals,
      shootout: shootout ? kicks : [],
      reds: upTo(m.reds),
      yellows: upTo(m.yellows),
      subs: upTo(m.subs, true),
    }];
  }
}
