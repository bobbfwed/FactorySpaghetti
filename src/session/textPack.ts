// A small synchronous text compressor for what the device keeps in the browser's localStorage,
// where every UTF-16 code unit counts as one character against the site's quota (about 5 million).
// The saves and move journals stored there are JSON text with much repetition; packed, they take
// a fraction of the room. Saves sent as files or links use the browser's own (asynchronous)
// compression instead; localStorage is read and written synchronously, so this one is too.
//
// Packed text:
//
//   PACK_MARKER (U+E000, then the format digit "1"), then the payload: a stream of bits, 15 bits
//   to a character, each character holding its 15 bits plus 0x20 (so every payload character lies
//   in U+0020..U+801F: no control characters, no surrogates).
//
// The bit stream starts with the length of the original text (32 bits) and its checksum (32 bits:
// FNV-1a over its UTF-16 code units); unpacking gives null unless the text it decodes has exactly
// that length and checksum, so a damaged entry is refused instead of read as different text.
// (A first draft of format 1 had no length and checksum. It was never released: only test devices
// can hold such entries, and they are not read; they count as damaged.)
//
// Then comes LZW coding over the text's UTF-16 code units, with the alphabet learnt as it
// goes. Codes are written low bit first, each as wide as the largest code the reader can meet at
// that point needs. Code 0 or 1 brings a code unit not seen before (its 8 or 16 bits follow),
// code 2 ends the stream, and codes from 3 on name the phrases of a dictionary that both sides
// build in the same order. While reading each token, the reader adds:
//   1. (from the second token on) the previous token followed by the first code unit of this one;
//   2. (when the token is a new code unit) that code unit on its own.
// A token may name the phrase that step 1 is about to add (the classic LZW case "KwKwK").
//
// A JSON text never starts with U+E000, so text stored before packing existed is told apart by the
// marker alone. Unpacking never throws and never runs away: damaged or made-up input, input that
// ends early or goes on after its end, or output beyond `maxLength` all give null.

/** The first character of every packed text, whatever its format digit (U+E000, private use). */
export const PACK_MARK_CHAR = String.fromCharCode(0xe000);
/** The start of every packed text: the marker character and the format digit. */
export const PACK_MARKER = `${PACK_MARK_CHAR}1`;

const BITS = 15;
const OFFSET = 0x20;
const LIT8 = 0;
const LIT16 = 1;
const END = 2;
const FIRST_CODE = 3;

/** Bits needed to write any code below `m` (m >= 2). */
function widthFor(m: number): number {
  return 32 - Math.clz32(m - 1);
}

/** The checksum of a text: 32-bit FNV-1a over its UTF-16 code units. */
export function textChecksum(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** A phrase of the packer's dictionary: its code, and the phrases one code unit longer. */
interface Phrase { code: number; next: Map<number, Phrase> | null }

/** Characters from an array of code units, a slice at a time (argument lists are limited). */
function fromCodes(codes: number[]): string {
  let s = '';
  for (let i = 0; i < codes.length; i += 8192) s += String.fromCharCode(...codes.slice(i, i + 8192));
  return s;
}

/** Pack a string (any UTF-16 text, lone surrogates included). Pure and deterministic. */
export function packText(text: string): string {
  const out: number[] = [];
  let acc = 0;
  let nbits = 0;
  const write = (value: number, width: number): void => {
    while (width > 0) {
      const room = BITS - nbits;
      const take = width < room ? width : room;
      acc |= (value & ((1 << take) - 1)) << nbits;
      value >>>= take;
      width -= take;
      nbits += take;
      if (nbits === BITS) { out.push(acc + OFFSET); acc = 0; nbits = 0; }
    }
  };

  const roots = new Map<number, Phrase>();
  let size = FIRST_CODE; // codes handed out so far
  let tokens = 0;
  /**
   * Write one token: a known phrase, or a new code unit. Every code below `size` can come next
   * (the reader's dictionary plus the phrase it adds before decoding this token).
   */
  const emit = (phrase: Phrase | null, unit: number): Phrase => {
    const width = widthFor(size);
    tokens++;
    if (phrase) { write(phrase.code, width); return phrase; }
    if (unit < 256) { write(LIT8, width); write(unit, 8); } else { write(LIT16, width); write(unit, 16); }
    const added: Phrase = { code: size++, next: null };
    roots.set(unit, added);
    return added;
  };

  const n = text.length;
  write(n, 32);
  write(textChecksum(text), 32);
  if (n > 0) {
    let unit = text.charCodeAt(0); // the first code unit of the phrase being matched
    let w: Phrase | null = roots.get(unit) ?? null; // that phrase (null: a new code unit)
    for (let i = 1; i < n; i++) {
      const c = text.charCodeAt(i);
      if (w) {
        const longer = w.next?.get(c);
        if (longer) { w = longer; continue; }
      }
      const done = emit(w, unit);
      (done.next ??= new Map()).set(c, { code: size++, next: null });
      unit = c;
      w = roots.get(c) ?? null;
    }
    emit(w, unit);
  }
  // The reader expects one code more than the dictionary holds once a token has been read.
  write(END, widthFor(size + (tokens > 0 ? 1 : 0)));
  if (nbits > 0) out.push(acc + OFFSET);
  return PACK_MARKER + fromCodes(out);
}

/** True when the text starts like packed text (of any format digit). */
export function isPackedText(text: string): boolean {
  return text.startsWith(PACK_MARK_CHAR);
}

/**
 * The text a packed text holds, or null when it is not packed text of this format, is damaged,
 * or would be longer than `maxLength` characters. Never throws.
 */
export function unpackText(packed: string, maxLength: number): string | null {
  try {
    return unpack(packed, maxLength);
  } catch {
    return null; // not expected; but a damaged entry must never become an exception
  }
}

function unpack(packed: string, maxLength: number): string | null {
  if (typeof packed !== 'string' || !packed.startsWith(PACK_MARKER)) return null;
  const n = packed.length;
  let pos = PACK_MARKER.length;
  let acc = 0;
  let nbits = 0;
  /** The next `width` bits, or -1 when the text ends first or holds a character out of range. */
  const read = (width: number): number => {
    let value = 0;
    let got = 0;
    while (got < width) {
      if (nbits === 0) {
        if (pos >= n) return -1;
        const ch = packed.charCodeAt(pos++) - OFFSET;
        if (ch < 0 || ch >= 1 << BITS) return -1;
        acc = ch;
        nbits = BITS;
      }
      const want = width - got;
      const take = want < nbits ? want : nbits;
      value += (acc & ((1 << take) - 1)) * 2 ** got;
      acc >>>= take;
      nbits -= take;
      got += take;
    }
    return value;
  };

  const length = read(32);
  const checksum = read(32);
  if (length < 0 || checksum < 0 || length > maxLength) return null;

  const phrases: string[] = []; // phrase of code FIRST_CODE + i
  const parts: string[] = [];
  let total = 0;
  let prev: string | null = null;
  for (;;) {
    const width = widthFor(FIRST_CODE + phrases.length + (prev === null ? 0 : 1));
    if (width > 30) return null;
    const code = read(width);
    if (code < 0) return null;
    if (code === END) break;
    let entry: string;
    let fresh = false;
    if (code === LIT8 || code === LIT16) {
      const unit = read(code === LIT8 ? 8 : 16);
      if (unit < 0) return null;
      entry = String.fromCharCode(unit);
      fresh = true;
    } else {
      const i = code - FIRST_CODE;
      if (i < phrases.length) entry = phrases[i]!;
      else if (i === phrases.length && prev !== null) entry = prev + prev.charAt(0);
      else return null;
    }
    if (prev !== null) phrases.push(prev + entry.charAt(0));
    if (fresh) phrases.push(entry);
    total += entry.length;
    if (total > length) return null; // never more than the stated length (itself at most maxLength)
    parts.push(entry);
    prev = entry;
  }
  // Nothing may follow the end but the zero bits that fill its last character.
  if (pos !== n || acc !== 0 || total !== length) return null;
  const text = parts.join('');
  return textChecksum(text) === checksum ? text : null;
}
