/**
 * Plays a finished match back from its event times: two ticks before kick-off, then ten match
 * minutes per tick, with every goal, card and sub, then extra time and the shootout if it had them,
 * then full time.
 */

import type { Match, MatchEvent, MatchState, Phase } from "./espn";
import { eventMinute } from "./text";

const SPEED = 10;
const PRE_TICKS = 2;
const FULL_TIME = 95;
/** For a match that went to extra time: 100' and 110' in its halves, the shootout at 120'. */
const FULL_TIME_ET = 130;

export class Replay {
  private tick = 0;
  private readonly match: Match;

  constructor(match: Match) {
    this.match = match;
  }

  private get minute(): number {
    return (this.tick - PRE_TICKS - 1) * SPEED;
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
    const upTo = (events: MatchEvent[]) => events.filter((e) => eventMinute(e.label) <= minute);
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
    else if (!shootout) phase = "et2";
    else [phase, clock] = ["pens", `Pens ${homePens}-${kicks.length - homePens}`];
    const pens = (n: number) => (shootout ? n : null);
    return [{
      ...m,
      home: { ...m.home, score: homeGoals, pens: state === "post" ? m.home.pens : pens(homePens) },
      away: { ...m.away, score: goals.length - homeGoals, pens: state === "post" ? m.away.pens : pens(kicks.length - homePens) },
      state,
      phase,
      period: phase === "pens" ? 5 : phase === "et1" ? 3 : phase === "et2" ? 4 : phase === "1h" || phase === "ht" ? 1 : 2,
      clock,
      goals,
      shootout: shootout ? kicks : [],
      reds: upTo(m.reds),
      yellows: upTo(m.yellows),
      subs: upTo(m.subs),
    }];
  }
}
