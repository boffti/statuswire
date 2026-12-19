// A wall as a short code for the `#w=` part of a link: the set of vendor numbers (lib/numbers.json), never their order.
// Bytes: a version byte; then a bit stream whose first bit says how the set is packed; then a CRC-8 over all of that.
// Packed as gaps (flag 0): 3 bits of Rice parameter k, then each gap between sorted numbers as a Rice code, that is
// q zero bits, a one, and k low bits. Packed as a bitmap (flag 1): bit i set when number i is on the wall. Whichever
// is shorter. Base64url without padding. No dependencies, so the browser and the checks run the same code.
const VERSION = 1;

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

const toText = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export function encodeWall(numbers: number[]): string {
  const set = [...new Set(numbers)].filter((n) => Number.isInteger(n) && n >= 0).sort((a, b) => a - b);
  const bytes = (bits: number[]) => Math.ceil(bits.length / 8);
  let best = gapBits(set, 0);
  for (let k = 1; k < 8; k++) {
    const bits = gapBits(set, k);
    if (bytes(bits) < bytes(best)) best = bits;
  }
  const map = [1, ...Array.from({ length: set.length ? set[set.length - 1] + 1 : 0 }, (_, i) => (set.includes(i) ? 1 : 0))];
  if (bytes(map) < bytes(best)) best = map;
  const body = new Uint8Array([VERSION, ...pack(best)]);
  return toText(new Uint8Array([...body, crc8(body)]));
}

export type Decoded = { numbers: number[]; unknownVersion?: number; error?: string };

export function decodeWall(code: string): Decoded {
  const fail = (error: string): Decoded => ({ numbers: [], error });
  if (!/^[A-Za-z0-9_-]+$/.test(code) || code.length % 4 === 1) return fail("not a wall code");
  const raw = atob(code.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
  if (bytes.length < 3) return fail("too short");
  if (bytes[0] !== VERSION) return { numbers: [], unknownVersion: bytes[0] };
  if (crc8(bytes.subarray(0, -1)) !== bytes[bytes.length - 1]) return fail("check code does not match");
  const data = bytes.subarray(1, -1);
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
      numbers.push((prev += g + 1));
    }
  }
  // A code is only ever written one way, so anything else was damaged, even if its check code happened to match.
  return encodeWall(numbers) === code ? { numbers } : fail("not written by statuswire");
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
