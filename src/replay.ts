/**
 * Plays a finished match back from its event times: two ticks before kick-off, then ten match
 * minutes per tick, with every goal, card and sub, then full time.
 */

import type { Match, MatchEvent, MatchState } from "./espn";
import { eventMinute } from "./text";

const SPEED = 10;
const PRE_TICKS = 2;
const FULL_TIME = 95;

export class Replay {
  private tick = 0;
  private readonly match: Match;

  constructor(match: Match) {
    this.match = match;
  }

  private get minute(): number {
    return (this.tick - PRE_TICKS - 1) * SPEED;
  }

  /** Whether the last tick reached full time: there is nothing more to play. */
  get finished(): boolean {
    return this.minute >= FULL_TIME;
  }

  /** The match as of the next tick. */
  matches(): Match[] {
    this.tick++;
    const m = this.match;
    const minute = this.minute;
    const upTo = (events: MatchEvent[]) => events.filter((e) => eventMinute(e.label) <= minute);
    const goals = upTo(m.goals);
    const homeGoals = goals.filter((g) => g.team === m.home.id).length;
    let state: MatchState = "in";
    let clock = `${minute}'`;
    if (minute < 0) [state, clock] = ["pre", ""];
    else if (minute >= FULL_TIME) [state, clock] = ["post", m.clock];
    else if (minute >= 45 && minute < 50) clock = "HT";
    return [{
      ...m,
      home: { ...m.home, score: homeGoals },
      away: { ...m.away, score: goals.length - homeGoals },
      state,
      clock,
      goals,
      reds: upTo(m.reds),
      yellows: upTo(m.yellows),
      subs: upTo(m.subs),
    }];
  }
}
