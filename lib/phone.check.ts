// Run: node --experimental-strip-types --no-warnings lib/phone.check.ts
// The phone grid fills its area exactly, never drops below a fingertip, walks down the ladder (tiles, icons with names,
// bare chips) as services are added, and owns up with "+N" only when even bare chips do not fit.
import assert from "node:assert/strict";
import { chipHeight, hotRows, LEVELS, MORE_H, phoneGrid, phoneSummary, quietOrder, ROW_H } from "./phone.ts";

const order = LEVELS.map((l) => l.level);
// Phones, and the frames wall mode and embeds hand to the phone layout when the desktop one does not fit.
for (const [w, h] of [[390, 689], [390, 560], [360, 600], [360, 420], [320, 480], [320, 240], [700, 400], [900, 600], [1280, 400], [1920, 300]]) {
  let last = 0;
  for (let n = 1; n <= 200; n++) {
    const g = phoneGrid(w, h, n);
    const where = `${w}x${h}, ${n} services`;
    const step = LEVELS[order.indexOf(g.level)];
    assert.equal(g.shown + g.more, n, `${where}: every service is shown or counted`);
    // The cells, and the "+N" cell when there is one, fit the grid, and the grid fills the area: no scrolling.
    assert.ok(g.shown + (g.more ? 1 : 0) <= g.cols * g.rows, `${where}: more cells than places`);
    assert.ok(Math.abs(g.cols * g.cellW - w) < 0.01 && Math.abs(g.rows * g.cellH - h) < 0.01, `${where}: the grid does not fill the area`);
    // No more rows than needed, so the empty places are all at the end of the last row.
    assert.ok((g.rows - 1) * g.cols < g.shown + (g.more ? 1 : 0), `${where}: an empty row`);
    // Every cell keeps its step's minimum size, which is never under a fingertip.
    assert.ok(g.cellW >= step.w && g.cellH >= step.h, `${where}: a ${g.level} cell is ${g.cellW.toFixed(1)}x${g.cellH.toFixed(1)}`);
    assert.ok(g.cellW >= 44 && g.cellH >= 44, `${where}: under a fingertip`);
    if (g.level === "tile" && n > 1) assert.ok(g.cols >= 2 && g.cols <= Math.max(4, Math.floor(w / 150)), `${where}: ${g.cols} tile columns`);
    // More services never make the cells say more.
    const at = order.indexOf(g.level);
    assert.ok(at >= last, `${where}: went back to ${g.level}`);
    last = at;
    if (g.more) assert.equal(g.level, "chip", `${where}: "+N" only at the last step`);
  }
}

// Each step of the ladder on an ordinary phone: 390x844 with one incident card leaves about 689px for the grid.
const at = (n: number) => phoneGrid(390, 689, n);
assert.deepEqual([at(1).level, at(1).cols], ["tile", 1]);
assert.deepEqual([at(6).level, at(6).cols], ["tile", 2]); // a few services: the largest tiles, two across
assert.equal(at(24).level, "tile");
assert.deepEqual([at(40).level, at(40).cols], ["tile", 4]); // the last count that still gets tiles
assert.equal(at(41).level, "icon");
assert.equal(at(60).level, "icon");
assert.equal(at(61).level, "chip");
assert.equal(at(100).level, "chip");
assert.equal(at(120).more, 0);
assert.ok(at(150).more > 0);
assert.equal(at(150).shown + 1, at(150).cols * at(150).rows); // "+N" takes the last place
// A smaller phone, or more incident cards, steps down sooner.
assert.equal(phoneGrid(360, 600, 40).level, "icon");
assert.equal(phoneGrid(390, 420, 30).level, "icon");

// A wider frame gets more columns than a phone, so its cells stay rich for longer.
assert.ok(phoneGrid(900, 600, 24).cols > 4);
assert.equal(phoneGrid(1280, 400, 60).more, 0);

// In wall mode and embeds the incident cards and the grid share the screen and nothing scrolls.
for (const [w, h] of [[320, 240], [390, 844], [700, 400], [900, 600], [1280, 400]]) {
  for (const n of [0, 9, 24, 60]) {
    for (let k = 0; k <= 8; k++) {
      const r = hotRows(h, w, n, k);
      const used = r * ROW_H + (r < k ? MORE_H : 0);
      assert.ok(r <= k && used <= h - (n ? 44 : 0), `${w}x${h}, ${n} quiet, ${k} incidents: ${r} cards take ${used}px`);
      if (r === k) assert.ok(k * ROW_H <= h, "all cards shown only when they fit");
    }
  }
}
assert.equal(hotRows(844, 390, 24, 1), 1);
assert.ok(hotRows(844, 390, 24, 6) < 6); // too many for one screen: the rest become "+N incidents"

// With several incidents the grid keeps room for every service as bare chips.
assert.equal(chipHeight(390, 8), 44);
assert.equal(chipHeight(390, 9), 88);

assert.equal(phoneSummary({ total: 31, down: 0, maint: 0, unread: 0 }), "None of 31 reporting incidents");
assert.equal(phoneSummary({ total: 31, down: 2, maint: 1, unread: 1 }), "2 of 31 reporting incidents");
assert.equal(phoneSummary({ total: 31, down: 1, maint: 0, unread: 0 }), "1 of 31 reporting an incident");
assert.equal(phoneSummary({ total: 31, down: 0, maint: 0, unread: 2 }), "29 of 31 normal · 2 unread");
assert.equal(phoneSummary({ total: 31, down: 0, maint: 1, unread: 0 }), "None of 31 reporting incidents · 1 in maintenance");

const s = (name: string, loud = false) => ({ name, loud });
assert.deepEqual(quietOrder([s("Zoom"), s("Slack", true), s("Asana"), s("Box", true)], (x) => x.loud).map((x) => x.name), ["Box", "Slack", "Asana", "Zoom"]);

console.log("phone: ok");
