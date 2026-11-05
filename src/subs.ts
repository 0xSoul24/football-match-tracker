/**
 * Substitutions, from ESPN's per-team match rosters.
 *
 * ESPN's per-match summary, which football.py reads, is about 400 KiB, more than the app heap
 * holds. A roster is 16 KiB and says who came on, for whom and when, by athlete id; each new sub
 * then takes two athlete lookups of 5 KiB for the names. So a followed match costs two requests
 * per poll while it is on, as few as this data allows.
 */

import { fetchText, type Match, type MatchEvent } from "./espn";
import { forEachElement } from "./scan";
import { surname } from "./text";

const CORE = "https://sports.core.api.espn.com/v2/sports/soccer/leagues";

interface RosterEntry {
  playerId?: number | string;
  athlete?: { $ref?: string };
  subbedIn?: {
    didSub?: boolean;
    replacementAthlete?: { $ref?: string };
    clock?: { value?: number; displayValue?: string };
  };
}

interface Tracked {
  /** Players whose coming on is already known. */
  known: Set<string>;
  rows: MatchEvent[];
  /** The match is over and its subs were read one last time. */
  done: boolean;
}

interface NewSub {
  id: string;
  team: string;
  on: string;
  off: string | undefined;
  minute: string;
  at: number;
}

async function athleteName(ref: string): Promise<string> {
  // ESPN's references are plain http; the same host answers https.
  const athlete = JSON.parse(await fetchText(ref.replace(/^http:/, "https:"))) as { displayName?: string };
  return surname(athlete.displayName ?? "");
}

async function rosterSubs(m: Match, team: string): Promise<NewSub[]> {
  const text = await fetchText(`${CORE}/${encodeURIComponent(m.league)}/events/${m.id}/competitions/${m.id}/competitors/${team}/roster`);
  const out: NewSub[] = [];
  forEachElement(text, "entries", (element) => {
    const entry = element as RosterEntry;
    const on = entry.athlete?.$ref;
    const sub = entry.subbedIn;
    if (!on || !sub?.didSub) return;
    out.push({
      id: String(entry.playerId ?? on),
      team,
      on,
      off: sub.replacementAthlete?.$ref,
      minute: sub.clock?.displayValue ?? "",
      at: sub.clock?.value ?? 0,
    });
  });
  return out;
}

/** The subs of each followed match, as far as they need announcing. */
export class Subs {
  private tracked = new Map<string, Tracked>();
  private stopped = false;

  /**
   * The subs of `m` to announce, in the order they became known; throws on a failed request. On
   * first sight of a match, nothing that already happened counts as new, as for goals and cards,
   * so no names are looked up for it. `all` asks for those too, for a replay.
   */
  async update(m: Match, all = false): Promise<MatchEvent[]> {
    let t = this.tracked.get(m.id);
    if (t?.done || m.state === "pre") return t?.rows ?? [];
    if (!t && m.state === "post" && !all) return [];
    const first = t === undefined;
    const found = [...await rosterSubs(m, m.home.id), ...await rosterSubs(m, m.away.id)];
    t ??= { known: new Set(), rows: [], done: false };
    this.tracked.set(m.id, t);
    const fresh = found.filter((s) => !(t as Tracked).known.has(s.id)).sort((a, b) => a.at - b.at);
    for (const sub of fresh) {
      if (this.stopped) break;
      if (!first || all) {
        const on = await athleteName(sub.on);
        const off = sub.off ? await athleteName(sub.off) : "";
        const names = off ? `${on} for ${off}` : on || "Sub";
        t.rows.push({ team: sub.team, label: `${names} ${sub.minute}`.trim() });
      }
      t.known.add(sub.id);
    }
    if (m.state === "post") t.done = true;
    return t.rows;
  }

  /** Forgets matches no longer followed, so this stays as small as the match list. */
  retain(ids: string[]): void {
    this.tracked.forEach((_, id) => {
      if (!ids.includes(id)) this.tracked.delete(id);
    });
  }

  stop(): void {
    this.stopped = true;
  }
}
