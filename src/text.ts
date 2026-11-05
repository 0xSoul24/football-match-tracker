/**
 * Device fonts are printable ASCII only, and the runtime has no `String.prototype.normalize`,
 * so accented Latin letters are folded by table: "Rüdiger" -> "Rudiger", "Højlund" -> "Hojlund".
 */

/** Latin-1 Supplement, U+00C0 to U+00FF, one entry per code point; "" drops the character. */
const LATIN1 = [
  "A", "A", "A", "A", "A", "A", "Ae", "C", "E", "E", "E", "E", "I", "I", "I", "I",
  "D", "N", "O", "O", "O", "O", "O", "x", "O", "U", "U", "U", "U", "Y", "Th", "ss",
  "a", "a", "a", "a", "a", "a", "ae", "c", "e", "e", "e", "e", "i", "i", "i", "i",
  "d", "n", "o", "o", "o", "o", "o", "", "o", "u", "u", "u", "u", "y", "th", "y",
];

/** Latin Extended-A, U+0100 to U+017F, as one base letter per code point (ligatures below). */
const EXTENDED_A =
  "AaAaAaCcCcCcCcDdDdEeEeEeEeEeGgGgGgGgHhHhIiIiIiIiIiIiJjKkkLlLlLlL" +
  "lLlNnNnNnnNnOoOoOoOoRrRrRrSsSsSsSsTtTtTtUuUuUuUuUuUuWwYyYZzZzZzs";

const SPECIAL: Record<string, string> = { "Œ": "Oe", "œ": "oe", "Ĳ": "IJ", "ĳ": "ij", "ı": "i", "ŀ": "l", "Ŀ": "L" };

/** `text` with accents folded and anything else outside printable ASCII dropped. */
export function ascii(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c >= 0x20 && c < 0x7f) out += text[i];
    else if (SPECIAL[text[i]] !== undefined) out += SPECIAL[text[i]];
    else if (c >= 0xc0 && c <= 0xff) out += LATIN1[c - 0xc0];
    else if (c >= 0x100 && c < 0x100 + EXTENDED_A.length) out += EXTENDED_A[c - 0x100];
    else if (c === 0x2019 || c === 0x2018) out += "'";
    else if (c === 0x2013 || c === 0x2014) out += "-";
  }
  return out;
}

/** "M. Baquerizo 22'" -> "M. Baquerizo" ("" when ESPN gives no name). */
export function player(label: string): string {
  return label.replace(/\s*\d+'(\+\d+')?$/, "");
}

/** "A. Grimaldo 53'" -> 53, "Rodri 90'+2'" -> 92. */
export function eventMinute(label: string): number {
  const nums = label.match(/\d+(?=')/g);
  let sum = 0;
  if (nums) for (const n of nums) sum += Number(n);
  return sum;
}

const SUFFIXES = ["Junior", "Jr", "Jr.", "Neto", "Filho", "Sobrinho"];

/**
 * "Fiona Liaigre" -> "Liaigre", "David Moller Wolfe" -> "Moller Wolfe", "Koke" -> "Koke", to keep
 * sub alerts short. ESPN gives subs only by full name: "Vinicius Junior" -> "Vinicius".
 */
export function surname(name: string): string {
  const text = ascii(name);
  const space = text.indexOf(" ");
  if (space < 0) return text;
  const rest = text.slice(space + 1);
  return rest === "" || SUFFIXES.includes(rest) ? text.slice(0, space) : rest;
}
