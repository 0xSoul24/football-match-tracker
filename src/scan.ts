/**
 * Walks a JSON document as text and hands each element of one top-level array to `onElement`,
 * parsed on its own.
 *
 * An ESPN scoreboard is 50-150 KiB of text, most of it odds, links and player stats. Parsing it
 * whole would take several times that in objects, well past the app heap; parsing one match at
 * a time keeps only one match's objects alive (about 15 KiB of text each), next to the text.
 *
 * Only structure is followed: brackets, and strings as whole tokens so the brackets inside them
 * are skipped. On the Bar, `indexOf` from an offset costs time in proportion to the whole text
 * (about 50 ms on 100 KiB) and each `exec` from `lastIndex` about 0.5 ms, so the tokens come
 * from a single native `replace` pass instead: about 0.1 ms each, 1-2 s for a busy matchday.
 */

/** A string (escapes unrolled, so long strings do not nest the matcher), or a bracket. */
const TOKEN = /"[^"\\]*(?:\\.[^"\\]*)*"|[{}[\]]/g;

/**
 * Calls `onElement` for each element of the array at top-level key `key`. Throws on text that is
 * not a JSON object or ends early; an element `onElement` throws on stops the walk.
 */
export function forEachElement(text: string, key: string, onElement: (element: unknown) => void): void {
  let depth = 0;
  /** The last string closed at depth 1: the key of the value that follows it. */
  let lastKey = "";
  /** Depth of the wanted array's elements, once inside it. */
  let inside = 0;
  let start = -1;
  let done = false;
  // The replacement is thrown away; "" keeps the string it builds small.
  text.replace(TOKEN, (token: string, at: number) => {
    if (done) return "";
    const c = token[0];
    if (c === '"') {
      if (depth === 1) lastKey = token.slice(1, -1);
    } else if (c === "{" || c === "[") {
      depth++;
      if (inside === 0 && depth === 2 && c === "[" && lastKey === key) inside = 3;
      else if (depth === inside && start < 0) start = at;
    } else {
      if (depth === inside && start >= 0) {
        onElement(JSON.parse(text.slice(start, at + 1)));
        start = -1;
      }
      depth--;
      // The array closed, or the document closed without it.
      if ((inside !== 0 && depth < 2) || depth === 0) done = true;
    }
    return "";
  });
  if (!done) throw new Error("JSON ended early");
}
