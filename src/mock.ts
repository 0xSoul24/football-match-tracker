/**
 * Two fictional matches for the demo setting, one simulated minute per real second: the second
 * kicks off 20 s after the first. Goals, cards, a sub and full time all come by within two minutes.
 */

import type { Match, MatchEvent, MatchState, Phase, Team } from "./espn";
import { eventMinute } from "./text";

const TEAMS: Team[] = [
  { id: "m1", abbr: "NBR", name: "Northbridge FC", color: "D81E2C", alt: "FFFFFF", logo: null, score: null, pens: null },
  { id: "m2", abbr: "RSU", name: "Riverside United", color: "1E5BD8", alt: "FFD400", logo: null, score: null, pens: null },
  { id: "m3", abbr: "HLC", name: "Harbor Lions", color: "11A04A", alt: "F2F2F2", logo: null, score: null, pens: null },
  { id: "m4", abbr: "ATH", name: "Ashford Athletic", color: "8E2BD8", alt: "F2F2F2", logo: null, score: null, pens: null },
];

/** Per match: goals as [minute, team index 0 home / 1 away, scorer]. */
const PLAN: [number, number, string][][] = [
  [[4, 0, "Dubois"], [44, 0, "Moreno"], [53, 0, "Dubois"]],
  [[49, 0, "Lindqvist"], [67, 0, "Kowalski"]],
];

export class MockSource {
  private readonly t0 = Date.now();

  matches(): Match[] {
    const minute = Math.floor((Date.now() - this.t0) / 1000);
    return PLAN.map((goals, i) => {
      const m = minute - i * 20;
      // Match minutes stand still for the 5 s of half-time, so events go by the clock, not by m.
      const played = m < 50 ? Math.min(m, 45) : m - 5;
      const [h, a] = [TEAMS[i * 2], TEAMS[i * 2 + 1]];
      const home = { ...h, score: 0 };
      const away = { ...a, score: 0 };
      const scored: MatchEvent[] = [];
      for (const [gm, side, scorer] of goals) {
        if (gm > played) continue;
        (side === 0 ? home : away).score++;
        scored.push({ team: side === 0 ? h.id : a.id, label: `${scorer} ${gm}'` });
      }
      let state: MatchState = "in";
      let phase: Phase = m < 45 ? "1h" : "2h";
      let clock = `${m < 45 ? m : m - 5}'`;
      if (m < 0) [state, phase, clock] = ["pre", "pre", ""];
      else if (m >= 95) [state, phase, clock] = ["post", "ft", "FT"];
      else if (m >= 45 && m < 50) [phase, clock] = ["ht", "HT"];
      const upTo = (events: MatchEvent[]) => events.filter((e) => eventMinute(e.label) <= played);
      return {
        id: `mock${i}`,
        home,
        away,
        state,
        phase,
        period: phase === "1h" || phase === "ht" ? 1 : 2,
        clock,
        kickoff: this.t0 + i * 20_000,
        league: "",
        goals: scored,
        shootout: [],
        reds: i === 0 ? upTo([{ team: h.id, label: "Kowalski 17'" }]) : [],
        yellows: i === 0 ? upTo([{ team: h.id, label: "Kowalski 9'" }, { team: a.id, label: "Moreno 31'" }]) : [],
        // Listed five minutes late, as ESPN may: it is announced a poll after it first shows.
        subs: i === 0 && played >= 65 ? [{ team: a.id, label: "Okafor for Silva 60'" }] : [],
      };
    });
  }
}
