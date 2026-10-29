/**
 * Draws frames on the Bar. Only elements that changed are sent and only ids that went away are
 * cleared; at most one request is in flight, and a frame that arrives meanwhile replaces any
 * other waiting one.
 *
 * Another app drawing at the same priority replaces everything on screen, and a BUSY session
 * (priority 90) refuses draws while it runs, and the API does not say when either ends. So every
 * REFRESH_MS the whole frame is sent again, and the screen comes back by itself afterwards.
 */

import type { DisplayDrawParams } from "@busy-app/busy-lib";
import { device } from "@shared/device";

export type Element = DisplayDrawParams["elements"][number];

/** Resend every element this often, even when nothing changed. */
const REFRESH_MS = 10_000;
/** After a failed draw, wait this long before trying again, doubling up to RETRY_MAX_MS. */
const RETRY_MS = 5000;
const RETRY_MAX_MS = 60_000;

export class Screen {
  /** What the Bar shows, by element id, as last sent. */
  private shown = new Map<string, string>();
  private waiting: Element[] | null = null;
  private busy = false;
  private retryAt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;
  private lastError = "";
  private closed = false;
  /** After a failed request the Bar's state is unknown: clear everything before the next draw. */
  private resync = false;
  /** When the whole frame is sent again. */
  private refreshAt = 0;

  private readonly app: string;

  constructor(app: string) {
    this.app = app;
  }

  /** Shows exactly `elements`: changed ones are sent, missing ones cleared. */
  show(elements: Element[]): void {
    if (this.closed) return;
    this.waiting = elements;
    this.pump();
  }

  /** Removes everything this app drew, and draws nothing after. */
  async close(): Promise<void> {
    this.closed = true;
    this.waiting = null;
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    await device.DisplayClear({ application_name: this.app });
  }

  private pump(): void {
    if (this.busy || this.waiting === null || this.closed) return;
    const now = Date.now();
    const wait = this.retryAt - now;
    if (wait > 0) {
      // A frame waits for the retry; the timer is the only one, and ends with close().
      this.retryTimer ??= setTimeout(() => {
        this.retryTimer = null;
        this.pump();
      }, wait);
      return;
    }
    const elements = this.waiting;
    this.waiting = null;
    const refresh = now >= this.refreshAt;
    const next = new Map<string, string>();
    const changed: Element[] = [];
    for (const element of elements) {
      const json = JSON.stringify(element);
      next.set(element.id, json);
      if (refresh || this.shown.get(element.id) !== json) changed.push(element);
    }
    const removed: string[] = [];
    this.shown.forEach((_, id) => {
      if (!next.has(id)) removed.push(id);
    });
    if (changed.length === 0 && removed.length === 0 && !this.resync) return;
    this.busy = true;
    // Draw first and clear after: with nothing of the app's on screen, even for a moment, the
    // Bar shows its own "Loading..." screen.
    const draw = () => (changed.length > 0 && !this.closed
      ? device.DisplayDraw({ application_name: this.app, priority: 50, elements: changed })
      : Promise.resolve(null));
    const request = this.resync
      ? device.DisplayClear({ application_name: this.app }).then(draw)
      : draw().then(() => (removed.length > 0 && !this.closed
        ? device.DisplayClear({ application_name: this.app, element_ids: removed })
        : null));
    void request
      .then(() => {
        this.shown = next;
        this.resync = false;
        this.failures = 0;
        this.lastError = "";
        if (refresh) this.refreshAt = Date.now() + REFRESH_MS;
      })
      .catch((err: unknown) => {
        // Another app may hold the screen (a BUSY session refuses draws below 90): resend it all later.
        const message = err instanceof Error ? err.message : String(err);
        if (message !== this.lastError) console.error(`match-tracker: could not draw: ${message}`);
        this.lastError = message;
        this.shown.clear();
        this.resync = true;
        this.retryAt = Date.now() + Math.min(RETRY_MS * 2 ** this.failures, RETRY_MAX_MS);
        this.failures++;
        if (this.waiting === null) this.waiting = elements;
      })
      .then(() => {
        this.busy = false;
        this.pump();
      });
  }
}
