/**
 * Two fictional matches for the demo setting, one simulated minute per real second: the second
 * kicks off 20 s after the first. Goals, cards and full time all come by within two minutes.
 */

import type { Match, MatchEvent, MatchState, Team } from "./espn";
import { eventMinute } from "./text";

const TEAMS: Team[] = [
  { id: "m1", abbr: "NBR", name: "Northbridge FC", color: "D81E2C", alt: "FFFFFF", logo: null, score: null },
  { id: "m2", abbr: "RSU", name: "Riverside United", color: "1E5BD8", alt: "FFD400", logo: null, score: null },
  { id: "m3", abbr: "HLC", name: "Harbor Lions", color: "11A04A", alt: "F2F2F2", logo: null, score: null },
  { id: "m4", abbr: "ATH", name: "Ashford Athletic", color: "8E2BD8", alt: "F2F2F2", logo: null, score: null },
];

/** Per match: goals as [minute, team index 0 home / 1 away, scorer]. */
const PLAN: [number, number, string][][] = [
  [[4, 0, "Okafor"], [38, 1, "Lindqvist"], [71, 0, "Moreno"]],
  [[23, 1, "Tanaka"], [80, 0, "Dubois"]],
];

export class MockSource {
  private readonly t0 = Date.now();

  matches(): Match[] {
    const minute = Math.floor((Date.now() - this.t0) / 1000);
    return PLAN.map((goals, i) => {
      const m = minute - i * 20;
      const [h, a] = [TEAMS[i * 2], TEAMS[i * 2 + 1]];
      const home = { ...h, score: 0 };
      const away = { ...a, score: 0 };
      const scored: MatchEvent[] = [];
      for (const [gm, side, scorer] of goals) {
        if (gm > m) continue;
        (side === 0 ? home : away).score++;
        scored.push({ team: side === 0 ? h.id : a.id, label: `${scorer} ${gm}'` });
      }
      let state: MatchState = "in";
      let clock = `${m < 45 ? m : m - 5}'`;
      if (m < 0) [state, clock] = ["pre", ""];
      else if (m >= 95) [state, clock] = ["post", "FT"];
      else if (m >= 45 && m < 50) clock = "HT";
      const upTo = (events: MatchEvent[]) => events.filter((e) => eventMinute(e.label) <= m);
      return {
        id: `mock${i}`,
        home,
        away,
        state,
        clock,
        kickoff: this.t0 + i * 20_000,
        goals: scored,
        reds: i === 0 ? upTo([{ team: h.id, label: "Kowalski 17'" }]) : [],
        yellows: i === 0 ? upTo([{ team: h.id, label: "Kowalski 9'" }, { team: a.id, label: "Moreno 31'" }]) : [],
      };
    });
  }
}
