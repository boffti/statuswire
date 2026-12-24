// A wall as a short code for the `#w=` part of a link: the set of vendor numbers (lib/numbers.json), never their order,
// and a fingerprint of each part someone chose of a vendor.
// Bytes: a version byte; in version 2, how many bytes the bit stream takes (7 bits a byte, low first, high bit set on
// all but the last); then a bit stream whose first bit says how the set is packed; then a CRC-8 over all of that. The
// length makes every cut code fail: base64url loses at least one byte with each character cut. Version 1, the same
// without the length, is still read, since links made with it are out there.
// Packed as gaps (flag 0): 3 bits of Rice parameter k, then each gap between sorted numbers as a Rice code, that is
// q zero bits, a one, and k low bits. Packed as a bitmap (flag 1): bit i set when number i is on the wall. Whichever
// is shorter. Base64url without padding. No dependencies, so the browser and the checks run the same code.
// Version 3 is version 2 with the chosen parts between the bit stream and the CRC, and is written only when there are
// any: how many vendors have chosen parts, then for each, in the set's order, how many vendors were passed over since the
// last one, how many fingerprints, and the fingerprints, sorted, two bytes each, high first. The counts are written like
// the length. The first one makes a code cut between two vendors fail too.
const READ = new Set([1, 2, 3]);
// The highest vendor number a link may hold: far past the catalogue, and low enough that a made-up link stays cheap to read.
const MOST = 0xffff;

// Sixteen bits standing for a part's full pin key (lib/health.ts): FNV-1a over its UTF-8, mixed and folded. Part of the
// link format, so it can never change. Not crypto.subtle, which plain http does not have.
// ponytail: 16 bits, so two of a vendor's parts can share one, and then both show. At 500 parts that is about 1 chosen
// part in 130. More bits need a new version.
export function fingerprint(key: string): number {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(key)) h = Math.imul(h ^ b, 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h ^ (h >>> 16)) & 0xffff;
}

// Fingerprints of the chosen parts, by vendor number.
export type Prints = Record<number, number[]>;
export const printsOf = (pins: Record<string, string[]> | undefined, number: Record<string, number>): Prints =>
  Object.fromEntries(Object.entries(pins ?? {}).map(([id, parts]) => [number[id], parts.map(fingerprint)]));

function crc8(bytes: Uint8Array) {
  let c = 0;
  for (const b of bytes) {
    c ^= b;
    for (let i = 0; i < 8; i++) c = c & 0x80 ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff;
  }
  return c;
}

function pack(bits: number[]) {
  const out = new Uint8Array(Math.ceil(bits.length / 8));
  bits.forEach((b, i) => (out[i >> 3] |= b << (7 - (i & 7))));
  return out;
}

const gapBits = (set: number[], k: number) => {
  const bits = [0, (k >> 2) & 1, (k >> 1) & 1, k & 1];
  let prev = -1;
  for (const n of set) {
    const g = n - prev - 1;
    prev = n;
    for (let q = g >> k; q > 0; q--) bits.push(0);
    bits.push(1);
    for (let i = k - 1; i >= 0; i--) bits.push((g >> i) & 1);
  }
  return bits;
};

const toText = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

const sorted = (numbers: number[]) => [...new Set(numbers)].filter((n) => Number.isInteger(n) && n >= 0).sort((a, b) => a - b);

// The set's bit stream, packed the shorter way.
function packSet(set: number[]) {
  const on = new Set(set);
  const bytes = (bits: number[]) => Math.ceil(bits.length / 8);
  let best = gapBits(set, 0);
  for (let k = 1; k < 8; k++) {
    const bits = gapBits(set, k);
    if (bytes(bits) < bytes(best)) best = bits;
  }
  const map = [1, ...Array.from({ length: set.length ? set[set.length - 1] + 1 : 0 }, (_, i) => (on.has(i) ? 1 : 0))];
  if (bytes(map) < bytes(best)) best = map;
  return pack(best);
}

const seal = (body: Uint8Array) => toText(new Uint8Array([...body, crc8(body)]));

function varint(n: number) {
  const out: number[] = [];
  for (; n >= 0x80; n >>= 7) out.push((n & 0x7f) | 0x80);
  return [...out, n];
}

export function encodeWall(numbers: number[], prints: Prints = {}): string {
  const set = sorted(numbers);
  const data = packSet(set);
  const chosen: number[] = [];
  let vendors = 0;
  let prev = -1;
  set.forEach((n, i) => {
    const list = sorted(prints[n] ?? []);
    if (!list.length) return;
    vendors++;
    for (const b of [...varint(i - prev - 1), ...varint(list.length)]) chosen.push(b);
    for (const p of list) chosen.push(p >> 8, p & 0xff);
    prev = i;
  });
  return seal(new Uint8Array([vendors ? 3 : 2, ...varint(data.length), ...data, ...(vendors ? varint(vendors) : []), ...chosen]));
}

// Version 1 as it was written, only to tell an old link that is whole from one that was damaged.
const encodeV1 = (numbers: number[]) => seal(new Uint8Array([1, ...packSet(sorted(numbers))]));

// `prints` only when the link holds chosen parts.
export type Decoded = { numbers: number[]; prints?: Prints; unknownVersion?: number; error?: string };

export function decodeWall(code: string): Decoded {
  const fail = (error: string): Decoded => ({ numbers: [], error });
  if (!/^[A-Za-z0-9_-]+$/.test(code) || code.length % 4 === 1) return fail("not a wall code");
  const raw = atob(code.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
  if (bytes.length < 3) return fail("too short");
  if (!READ.has(bytes[0])) return { numbers: [], unknownVersion: bytes[0] };
  if (crc8(bytes.subarray(0, -1)) !== bytes[bytes.length - 1]) return fail("check code does not match");
  const last = bytes.length - 1; // where the check code is
  let at = 1;
  // A count as varint() wrote it, or NaN, which fails every comparison below, when the bytes run out first.
  const count = () => {
    let n = 0;
    for (let shift = 0; at < last && shift <= 28; shift += 7) {
      const b = bytes[at++];
      n += (b & 0x7f) * 2 ** shift;
      if (!(b & 0x80)) return n;
    }
    return NaN;
  };
  const length = bytes[0] === 1 ? last - at : count();
  if (!(bytes[0] === 3 ? at + length < last : at + length === last)) return fail("cut short");
  const data = bytes.subarray(at, (at += length));
  const bit = (i: number) => (data[i >> 3] >> (7 - (i & 7))) & 1;
  const end = data.length * 8;
  const numbers: number[] = [];
  if (bit(0)) {
    for (let i = 1; i < end; i++) if (bit(i)) numbers.push(i - 1);
  } else {
    const k = (bit(1) << 2) | (bit(2) << 1) | bit(3);
    let i = 4;
    let prev = -1;
    // Padding is zero bits, and every code holds a one, so a tail with no one left in it is the end.
    for (;;) {
      let q = 0;
      for (; i < end && !bit(i); i++) q++;
      if (i >= end) break;
      i++;
      if (i + k > end) return fail("cut short");
      let g = q;
      for (let j = 0; j < k; j++) g = (g << 1) | bit(i++);
      if (q > MOST || prev + g + 1 > MOST) return fail("not a wall code");
      numbers.push((prev += g + 1));
    }
  }
  // Nothing here trusts a count: each vendor must be in the set, and its fingerprints must fit in the bytes that are left.
  let prints: Prints | undefined;
  if (bytes[0] === 3) {
    prints = {};
    let index = -1;
    const vendors = count();
    if (!(vendors <= numbers.length)) return fail("cut short");
    for (let v = 0; v < vendors; v++) {
      index += count() + 1;
      const n = count();
      if (!(index < numbers.length && at + n * 2 <= last)) return fail("cut short");
      prints[numbers[index]] = Array.from({ length: n }, () => (bytes[at++] << 8) | bytes[at++]);
    }
    if (at !== last) return fail("cut short");
  }
  // A code is only ever written one way, so anything else was damaged, even if its check code happened to match.
  // Version 1 is checked against how version 1 wrote it, so an old link still reads as the wall it was made for.
  const again = bytes[0] === 1 ? encodeV1(numbers) : encodeWall(numbers, prints);
  return again === code ? { numbers, ...(prints && { prints }) } : fail("not written by statuswire");
}

// The three ways to show a wall elsewhere, for a code and the wall's own address (`path`, as on the wall: "/"). The wall's
// menu and the wall settings page both copy these, so they always agree. The TV link is the view link in wall mode
// (docs/wall-on-a-tv.md). The embed points at /embed beside the wall, the one address other sites may frame.
export function shareLinks(code: string, origin: string, path: string) {
  return {
    view: `${origin}${path}#w=${code}`,
    tv: `${origin}${path}?wall#w=${code}`,
    embed: `<iframe src="${origin}${path.replace(/[^/]*$/, "")}embed#w=${code}" title="statuswire" style="width:100%;aspect-ratio:16/9;border:0" allow="screen-wake-lock" loading="lazy"></iframe>`,
  };
}
