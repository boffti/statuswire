"use client";

// Keeps this browser's copy of an organization's walls (lib/walls.ts) in step with the server. Loaded only in Accounts
// mode, by components/account-walls.tsx, on pages that show the person's walls. A change is made to the copy at once and
// sent a second after the last one, or when the page is hidden; what cannot be sent stays in the copy and is tried
// again. What the server holds is read when a page opens, when it comes back into view and every 5 minutes, since a TV
// never leaves view. What is decided about it all is in lib/account-walls.ts.
//
// Three rules keep it right when answers are late or lost, or somebody else sits down at the computer:
// - Nothing is sent for a person until /api/me has said, on this page load, that they are the one signed in (setHere), and
//   every change names that person, so that the server can refuse it if they are not any more.
// - What is sent is written down first, and sent again word for word until it has an answer. Only then is anything
//   newer sent of the same wall. A new wall carries the id of its request, so the second time makes no second wall.
// - An answer counts only if it is whole, and only in the turn that asked for it (newTurn). Any other is no answer.
import { useEffect } from "react";
import { toastManager } from "@/components/ui/toast";
import { type Asked, cannot, copyIn, forgotten, isAsked, prepare, refreshed, taken, text, toOffer, unsent, unsentNames } from "@/lib/account-walls";
import { type Answer, api, isMe, type Me, OFFLINE, UNSAVED } from "@/lib/accounts-api";
import { T } from "@/lib/accounts-text";
import { ask, lastMe, ME } from "@/lib/answers";
import { useMeKnown } from "@/lib/use-me";
import { browserWalls, canEdit, type Copy, copyShown, dropCopy, type Here, isLeaving, isServerWall, LEAVING_MS, newId, onWalls, readCopy, setHere, starter, storedCopy, type Wall, whoIsHere, writeCopy } from "@/lib/walls";

const W = T.walls;
const SAVE_MS = 1000;
const LOOK_MS = 5 * 60_000;
const AGAIN_MS = 30_000;
const GIVE_UP_MS = 15_000;
const ASKED_KEY = "statuswire:walls-copied"; // which of the browser's own walls were copied, or said "Not now" to: ids only

const titled = (name: string) => name.trim() || W.untitled;
const quoted = (names: string[]) => names.map((n) => `“${titled(n)}”`).join(", ");
const wallsOf = (org: string) => `/api/organizations/${encodeURIComponent(org)}/walls`;
const list = async (org: string) => {
  const r = await api<{ walls?: unknown }>(wallsOf(org), undefined, { giveUpMs: GIVE_UP_MS });
  const walls = r.data.walls;
  if (!r.ok) return { ...r, walls: null };
  return Array.isArray(walls) && walls.every(isServerWall) ? { ...r, walls } : { ...OFFLINE, walls: null };
};

// One tab at a time talks to the server or takes the copy away: it saves asking twice, and a tab that is signing out is
// not given a new copy by another. Every address Accounts mode allows (https, or localhost) has Web Locks; a browser
// without them goes on alone. A tab the browser has put to sleep can hold the lock for good, so after a while it is taken
// from it, and so it is from one whose answers are slow. That is safe: what both send is the same request, and an answer
// that comes after its turn changes nothing.
const LOCK_MS = 5000;
const lock = <R>(f: (on: On) => Promise<R>): Promise<R> =>
  new Promise((ok, no) => {
    let began = false;
    const go = async () => {
      if (began) return; // once, though a tab that slept through all this can get the lock twice
      began = true;
      await f(newTurn()).then(ok, no);
    };
    const locks = navigator.locks;
    if (!locks) return void go();
    const name = "statuswire:walls";
    // Rejected when it waited too long; also when another tab took the lock from this one, which goes on all the same.
    locks.request(name, { signal: AbortSignal.timeout(LOCK_MS) }, go).catch(() => {
      if (!began) locks.request(name, { steal: true }, go).catch(() => void go());
    });
  });

// Each turn has an id, stored where every tab sees it at once, and starting one ends the one before, wherever that was.
// Whoever has waited for an answer looks whether the turn is still theirs, in the same breath as they write: a tab that
// wakes up has nothing else to tell it that it slept.
// ponytail: where storage takes nothing, only the turns of one tab are told apart. Such a tab keeps its copy to itself.
const TURN_KEY = "statuswire:walls-turn";
type On = () => boolean;
let turns = 0;
const storedTurn = () => {
  try {
    return localStorage.getItem(TURN_KEY);
  } catch {
    return null;
  }
};
function newTurn(): On {
  const nth = ++turns;
  try {
    localStorage.setItem(TURN_KEY, newId());
  } catch {}
  const id = storedTurn();
  return () => nth === turns && storedTurn() === id;
}
// The turn was taken over. Whoever took it may have closed since, so go on from who is here, but after a while: asked at
// once, that is one more turn, which takes over the one that took this one, and with slow answers so on for ever. If they
// signed out or opened another organization, the stored copy says so at once (start() below).
function over(): false {
  clearTimeout(again);
  again = setTimeout(look, AGAIN_MS);
  return false;
}

// ---------- how it stands ----------

let failing = 0; // the status of the last answer that was of no use, -1 for no answer at all; 0 when all is well
// Walls the server refused as they were, so they are not sent again until they change.
const refused = new Map<string, string>();
const why = (c: Copy, w: Wall) => cannot(c, w) ?? (refused.get(w.id) === text(w) ? W.why.refused : null);

// "a, b" and why, once for each reason.
function reasons(walls: { name: string; why: string }[]) {
  const by = new Map<string, string[]>();
  for (const w of walls) by.set(w.why, [...(by.get(w.why) ?? []), w.name]);
  return [...by].map(([reason, names]) => W.left(quoted(names), reason)).join(" ");
}

// The one line under a page: nothing while all is saved or on its way.
export function unsavedLine(): string {
  const c = copyShown();
  if (!c) return "";
  const not = unsent(c).flatMap((w) => (why(c, w) ? [{ name: w.name, why: why(c, w)! }] : []));
  if (not.length) return W.refused(reasons(not), c.org.name);
  return failing && unsentNames(c).length ? W.notSaved(c.org.name) : "";
}
// The organization that is open, while its walls could not be read: the page then shows none.
export const notLoaded = () => (failing && typeof whoIsHere() === "object" && whoIsHere() && !copyShown() ? opened : "");
let opened = "";

// Our own writes and news are told to the page like any change, but are no reason to send anything.
let telling = false;
function tell(f: () => void) {
  telling = true;
  try {
    f();
  } finally {
    telling = false;
  }
}
const news = () => tell(() => dispatchEvent(new Event(STATUS)));
const STATUS = "statuswire:walls-status";
export function onStatus(f: () => void) {
  const off = onWalls(f);
  addEventListener(STATUS, f);
  return () => (off(), removeEventListener(STATUS, f));
}

// The copy of one person and one organization, if it is still the one stored, that person is known to be here and the turn
// is not over. All that is sent, and all that is written after an answer, goes through this.
type Whose = { who: string; org: string; on: On };
const whose = (c: Copy, on: On): Whose => ({ who: c.who, org: c.org.id, on });
function held({ who, org, on }: Whose): Copy | null {
  const [c, now] = [on() ? readCopy() : null, whoIsHere()];
  return c && now && now !== "unsaid" && now.who === who && c.who === who && c.org.id === org ? c : null;
}
// Changes the copy as it is now, not as it was before an answer came.
function patch(w: Whose, f: (c: Copy) => Copy) {
  const c = held(w);
  if (c) tell(() => writeCopy(f(c)));
}

let again: ReturnType<typeof setTimeout> | undefined;
let askedAt = 0;
// Who is signed in and which organization is open may be what changed: asking is what starts everything else, through
// sync() below. Never twice within seconds, so an answer that keeps being refused is not a loop.
// While someone is signing out in another tab, say: it asks again when that has had its time.
const lookAfter = (c: Copy) => (clearTimeout(again), void (again = setTimeout(look, c.leaving! - Date.now() + 1)));
export function look() {
  askedAt = Date.now();
  clearTimeout(again);
  void ask(ME);
}
function failed(r: Answer<unknown>): false {
  failing = r.status || -1;
  clearTimeout(again);
  if ([401, 403, 404, 409].includes(r.status) && Date.now() - askedAt > 5000) look();
  else again = setTimeout(look, AGAIN_MS);
  news();
  return false;
}

// ---------- sending ----------

const readAsked = (): Asked => {
  try {
    const asked: unknown = JSON.parse(localStorage.getItem(ASKED_KEY) ?? "{}");
    return isAsked(asked) ? asked : {};
  } catch {
    return {};
  }
};
function remember(org: string, what: "copied" | "later", ids: string[]) {
  const all = readAsked();
  try {
    localStorage.setItem(ASKED_KEY, JSON.stringify({ ...all, [org]: { ...all[org], [what]: [...new Set([...(all[org]?.[what] ?? []), ...ids])] } }));
  } catch {
    // No room to remember it: they are asked again.
  }
}
// Remembered as copied only once the server has it.
const madeOf = (c: Copy | null) => {
  const own = new Set(browserWalls()?.walls.map((w) => w.id));
  const ids = Object.keys(c?.saved ?? {}).filter((id) => own.has(id) && !readAsked()[c!.org.id]?.copied?.includes(id));
  if (ids.length) remember(c!.org.id, "copied", ids);
};

// Reads what the server holds and takes it in.
async function pull(w: Whose): Promise<boolean> {
  const r = await list(w.org);
  if (!w.on()) return over();
  if (!r.walls) return failed(r);
  let deleted: { name: string; kept: boolean }[] = [];
  patch(w, (c) => {
    const now = refreshed(c, r.walls, newId);
    deleted = now.deleted;
    return now.copy;
  });
  const c = held(w);
  madeOf(c);
  if (c && copyShown()) for (const d of deleted) toastManager.add({ title: W.deleted(titled(d.name)), description: (d.kept ? W.deletedKept : W.deletedWhat)(c.org.name), type: "info", timeout: 15_000 });
  failing = 0;
  return true;
}

// Sends everything that is waiting, one thing at a time, each read from the copy as it is then. True: nothing is left
// but what the server will not take.
async function push(w: Whose): Promise<boolean> {
  const post = (path: string, body: object) => api<{ ok?: boolean; id?: unknown; name?: unknown; version?: unknown; wall?: unknown }>(wallsOf(w.org) + path, { userId: w.who, ...body }, { giveUpMs: GIVE_UP_MS, keepalive: true });
  // ponytail: gives up after 200 requests in one go, which only two computers changing one wall without a pause could need.
  for (let n = 0; n < 200; n++) {
    const c = held(w);
    if (!c || c.org.role === "viewer") return true;

    const gone = c.gone.find((id) => !c.sent[id]?.request);
    if (gone !== undefined) {
      const was = c.saved[gone];
      const r = was && (await post(`/${encodeURIComponent(was.id)}/delete`, {}));
      if (!w.on()) return over();
      if (r && !(r.ok && r.data.ok) && r.data.error !== "not_found") return failed(r.ok ? OFFLINE : r);
      patch(w, (x) => forgotten(x, gone));
      continue;
    }

    // First what has had no answer, as it was sent; then the first wall that has something new.
    let id = Object.keys(c.sent)[0];
    if (id === undefined) {
      const next = unsent(c).find((x) => !why(c, x));
      if (!next) {
        failing = 0;
        news();
        return true;
      }
      id = next.id;
      patch(w, (x) => ({ ...x, sent: { ...x.sent, [id]: { ...prepare(next), ...(x.saved[id] ? {} : { request: crypto.randomUUID() }) } } }));
    }
    const sent = held(w)?.sent[id];
    if (!sent) continue;
    const { request, name, contents } = sent;
    const was = c.saved[id];
    const r = request ? await post("", { request, name, contents }) : await post(`/${encodeURIComponent(was.id)}/save`, { version: was.version, name, contents });
    if (!w.on()) return over();
    const now = { id: was?.id, ...r.data };
    if (r.ok) {
      if (typeof now.id !== "string" || typeof now.name !== "string" || !Number.isInteger(now.version)) return failed(OFFLINE);
      patch(w, (x) => taken(x, id, now as { id: string; name: string; version: number }));
      if (request) madeOf(held(w));
    } else if (r.data.error === "wall_changed") {
      const { wall } = r.data;
      if (!isServerWall(wall)) return failed(OFFLINE);
      patch(w, (x) => refreshed(x, [{ ...wall, id: was.id }], newId, false).copy);
    } else if (r.data.error === "not_found" && !request) {
      if (!(await pull(w))) return false; // the wall is gone, or this person's place in the organization
    } else if (r.data.error === "too_many_walls") {
      patch(w, (x) => ({ ...x, sent: {} }));
      if (!(await pull(w))) return false; // how many there are is what says that it does not fit
    } else if (["invalid_name", "invalid_wall", "bad_request", "wall_too_big", "too_large"].includes(r.data.error ?? "")) {
      refused.set(id, JSON.stringify({ name, contents }));
      patch(w, (x) => ({ ...x, sent: Object.fromEntries(Object.entries(x.sent).filter(([k]) => k !== id)) }));
    } else return failed(r);
  }
  return failed(OFFLINE);
}

// ---------- keeping in step ----------

// What of a copy is not saved, said to the person it belongs to and nobody else.
function lost(c: Copy | null, reason: string, theirs = true, onClose?: () => void): boolean {
  const names = c ? unsentNames(c) : [];
  if (names.length) toastManager.add({ title: theirs ? W.lost(quoted(names)) : W.lostSome, description: reason, type: "warning", timeout: 0, onClose });
  return names.length > 0;
}

const hereOf = (me: Me | null): Here => (me?.organization ? { who: me.user.id, org: me.organization.id } : null);

// After every answer to "who is signed in": this person's organization, as it is open now, is what this browser holds.
export function sync(me: Me | null): Promise<void> {
  const last = whoIsHere();
  // At once, and not when it is this tab's turn: from here on nobody is shown another's walls, nor those of another
  // organization, and nothing more is sent for anybody else.
  tell(() => setHere(hereOf(me)));
  const now = whoIsHere();
  // Nobody is signed in, nor was, and there is no copy: nothing for a turn to keep apart, and nothing to store about it.
  if (!now && !last && !readCopy()) return Promise.resolve(tell(dropCopy));
  return lock(async (on) => {
    if (whoIsHere() !== now) return; // there is a newer answer
    let c = readCopy();
    const org = me?.organization;
    if (!me || !org || !now || now === "unsaid") {
      // Who is at the computer now is not known: walls are named only if this page has shown them to their owner before.
      const theirs = !!c && (me ? me.user.id === c.who : !!last && last !== "unsaid" && last.who === c.who);
      if (theirs || !me) lost(c, me ? W.lostOrganization(c?.org.name ?? "") : W.lostSignedOut, theirs);
      return tell(dropCopy);
    }
    opened = org.name;
    const w = { ...now, on };
    // Someone else's: never shown to this person, not even its names, and never sent as theirs.
    // Asked once more first: an answer that was long on its way may be about the person before.
    if (c && c.who !== now.who) {
      const r = await api<Me>(ME, undefined, { giveUpMs: GIVE_UP_MS });
      if (!on()) return void over();
      if (whoIsHere() !== now) return;
      if (!r.ok || !isMe(r.data)) return void failed(r.ok ? OFFLINE : r);
      if (r.data.user.id !== now.who) return look();
      tell(dropCopy);
      c = null;
    }
    if (c?.org.id === org.id) {
      if (isLeaving(c)) return lookAfter(c);
      if (c.leaving) patch(w, (x) => ({ ...x, leaving: undefined })); // it came to nothing: that page was closed, say
      if (c.org.role !== org.role || c.org.name !== org.name) {
        const back = org.role === "viewer" && unsentNames(c).length > 0;
        if (back) lost(c, W.lostViewer(org.name));
        patch(w, (x) => {
          const walls = Object.entries(x.saved).map(([id, s]) => ({ ...s.contents, id, name: s.name }));
          return { ...x, org: { id: org.id, name: org.name, role: org.role }, ...(back && { walls: walls.length ? walls : [starter(newId())], sent: {}, gone: [] }) };
        });
      }
      // Sent first, then read, then what joining the two left to send.
      if ((await push(w)) && (await pull(w))) await push(w);
      return news();
    }
    // Another organization is open now, or this browser has no copy yet.
    const r = await list(org.id);
    if (!on()) return void over();
    if (!r.walls) return void failed(r);
    // What was not sent to the one that was open goes there first.
    if (c) await push(whose(c, on));
    if (!on()) return void over();
    if (whoIsHere() !== now) return;
    const old = readCopy();
    lost(old, [403, 404].includes(failing) ? W.lostOrganization(old?.org.name ?? "") : W.lostRefused);
    refused.clear();
    failing = 0;
    const first: Copy = { who: now.who, org: { id: org.id, name: org.name, role: org.role }, current: "", walls: [], saved: {}, sent: {}, gone: [] };
    tell(() => writeCopy(refreshed(first, r.walls, newId).copy));
    news();
  });
}

// No answer to who is signed in. If this page load never had one, the copy is shown and changed, and without one the
// browser's own walls are.
export function unreachable() {
  if (whoIsHere() === undefined) tell(() => setHere("unsaid"));
  failed(OFFLINE);
}

// For a page that shows the person's walls, for as long as it does (components/account-walls.tsx). Every answer is a new
// object, one like the last too: asking again, and failing again, are each something to go on from.
export function useWallsInStep() {
  const known = useMeKnown();
  useEffect(() => start(), []);
  useEffect(() => {
    if (known.problem) unreachable();
    else if (known.data !== undefined) void sync(known.data);
  }, [known]);
}
function start() {
  let soon: ReturnType<typeof setTimeout> | undefined;
  const stored = () => {
    const c = storedCopy();
    return c ? `${c.who} ${c.org.id}` : "";
  };
  let had = stored();
  // The server has not said who is here for this long: do without meanwhile.
  const slow = setTimeout(() => whoIsHere() === undefined && tell(() => setHere("unsaid")), 10_000);
  const send = () => {
    clearTimeout(soon);
    soon = undefined;
    const c = copyShown();
    if (c && whoIsHere() !== "unsaid") void lock((on) => push(whose(c, on))).then(news);
  };
  const heard = (e?: Event) => {
    if ((e as StorageEvent | undefined)?.key === TURN_KEY) return;
    const now = stored();
    // Another tab signed in or out, or opened another organization: this page's own idea of who is here is old.
    if (now !== had && !telling) look();
    had = now;
    if (telling) return;
    const leaver = readCopy();
    if (leaver && isLeaving(leaver)) lookAfter(leaver);
    const c = copyShown();
    if (!c || (!c.gone.length && !unsent(c).some((w) => !why(c, w)))) return;
    // Made in another tab: that one sends it, and to ask for a turn at each of its steps would take the turn from it at each.
    // Here only in case that tab is gone.
    if (e?.type === "storage") return void (soon ??= setTimeout(send, AGAIN_MS));
    clearTimeout(soon);
    soon = setTimeout(send, SAVE_MS);
  };
  const seen = () => {
    if (document.visibilityState === "hidden") return void (soon && send());
    back();
  };
  const back = () => void (whoIsHere() && look());
  const off = onWalls(heard);
  document.addEventListener("visibilitychange", seen);
  addEventListener("online", back);
  const every = setInterval(() => document.visibilityState === "visible" && back(), LOOK_MS);
  return () => {
    off();
    document.removeEventListener("visibilitychange", seen);
    removeEventListener("online", back);
    clearInterval(every);
    clearTimeout(slow);
    if (soon) send();
  };
}

// ---------- leaving ----------

// The copy that must not go unsaved without a word: the one stored, shown now or not, unless somebody else is here. With
// nobody here it is still that of whoever was: their session has only just ended, and they have not been told.
function owed(): Copy | null {
  const [c, now] = [readCopy(), whoIsHere()];
  return c && (!now || now === "unsaid" || now.who === c.who) ? c : null;
}
// The walls in it with changes the server does not have, named in one string; "" for none.
export function unsaved(): string {
  const c = owed();
  return c ? quoted(unsentNames(c)) : "";
}
// The changes themselves, to tell whether there are others since.
function changes(): string {
  const c = owed();
  return c ? JSON.stringify([unsent(c), c.gone]) : "";
}

// Whose the stored copy is, before it goes. A page without walls has not asked who is here, and one that slept, waiting
// for its turn say, may have an old idea of it. False: it is not this person's, and the server cannot say if they still
// are; or the turn is over, and somebody else may be here by now.
async function sure(on: On): Promise<boolean> {
  if (!on()) return over();
  if (copyShown() || !readCopy()) return true;
  const r = await api<Me>(ME, undefined, { giveUpMs: GIVE_UP_MS });
  if (!on()) return over();
  if (r.ok && isMe(r.data)) tell(() => setHere(hereOf(r.data)));
  else if (r.status === 401) {
    tell(() => setHere(null));
    look();
  } else if (whoIsHere() === undefined) tell(() => setHere("unsaid"));
  else return !whoIsHere() || whoIsHere() === "unsaid";
  return true;
}

// Everything after which this browser is not to hold the walls it holds now: signing out, deleting the account, opening,
// leaving or deleting an organization, joining one. What is not saved yet is sent first. If some of it cannot be, nothing
// is done and the answer names it (`unsaved`), for the page to ask; `accepted` are the names the person has been shown. What
// is changed after that yes, while this waits for its turn, is not covered by it, even in the same wall: they are asked again.
// While `f` asks the server the pages show no walls, in any tab, so nothing can be changed that would then be lost. Once
// it has, the copy goes before any other tab can put it back, and who is here has to be asked again.
export async function leaving<R>(f: () => Promise<Answer<R>>, accepted?: string): Promise<Answer<R>> {
  const then = changes();
  return lock(async (on) => {
    if (!(await sure(on))) return OFFLINE as Answer<R>;
    if (unsaved()) {
      await push(whose(owed()!, on));
      if (!(await sure(on))) return OFFLINE as Answer<R>;
    }
    const names = unsaved();
    if (names && (names !== accepted || changes() !== then)) return { ok: false, status: 0, data: { error: UNSAVED, names } as unknown as Answer<R>["data"] };
    const c = readCopy();
    const until = Date.now() + LEAVING_MS;
    if (c) tell(() => writeCopy({ ...c, leaving: until }));
    const r = await f();
    // What another tab asked for in the meantime is not to be written either: not even where there was no copy.
    if (r.ok) newTurn();
    const now = readCopy();
    // The server took so long that another tab has gone on without this one, and has something to send: that tab sends it,
    // or names it, as soon as it learns who is here; after a sign-out signedOut() does.
    const newer = !!now && now.leaving !== until && unsentNames(now).length > 0;
    if (r.ok) tell(() => (setHere(undefined), newer || dropCopy()));
    // Another way out may have been under way before this one, and still be: the pages stay as they were then.
    else if (now?.leaving === until) tell(() => writeCopy({ ...now, leaving: c?.leaving }));
    return r;
  });
}

// Once signed out: what was changed all the same, because the server took so long that the pages had come back. Nobody can
// send it now, and the next person to sign in may be somebody else, so it is said at once and the copy goes. True: it was
// said, and `closed` follows when they have closed the message. A page that loads again before that takes it away.
export function signedOut(closed: () => void): boolean {
  const c = readCopy();
  const said = lost(c, W.lostSignedOut, lastMe()?.user.id === c?.who, closed);
  tell(dropCopy);
  return said;
}

// ---------- copying the browser's own walls ----------

// Which could be copied, by id, as one string: for useSyncExternalStore. fresh: only those not said "Not now" to.
export function offered(orgs: string[], fresh: boolean): string {
  const c = copyShown();
  if (!c || !canEdit()) return "";
  const asked = readAsked();
  return toOffer(browserWalls(), c, asked, orgs)
    .filter((w) => !fresh || !asked[c.org.id]?.later?.includes(w.id))
    .map((w) => w.id)
    .join(" ");
}
// The organization to copy to, if there may be something to copy: only then is it worth asking which others there are.
export const offeredTo = (fresh: boolean) => {
  const id = copyShown()?.org.id;
  return id && offered([id], fresh) ? id : null;
};

export function notNow(ids: string[]) {
  const c = copyShown();
  if (c) remember(c.org.id, "later", ids);
  news();
}

// Inside the lock, and from what is stored then: a second click or another tab finds nothing left to copy.
export const copyWalls = (org: string, ids: string[], orgs: string[]) =>
  lock(async (on) => {
    const c = copyShown();
    const own = browserWalls();
    if (!own || c?.org.id !== org || !canEdit()) return;
    const done = copyIn(c, toOffer(own, c, readAsked(), orgs).filter((w) => ids.includes(w.id)), own.current);
    if (done.left.length) remember(org, "later", done.left.map((x) => x.wall.id));
    if (done.copied.length) {
      tell(() => writeCopy(done.copy));
      await push(whose(c, on));
    }
    // Said to be copied only once the server has them. Until then the line under the page says they are not saved.
    const saved = held(whose(c, on))?.saved ?? {};
    const n = done.copied.filter((w) => saved[w.id]).length;
    if (done.left.length)
      toastManager.add({
        title: [n ? W.copied(n, c.org.name) : "", W.notCopied(done.left.length)].filter(Boolean).join(". "),
        description: reasons(done.left.map((x) => ({ name: x.wall.name, why: x.why }))),
        type: "warning",
        timeout: 0,
      });
    else if (n) toastManager.add({ title: W.copied(n, c.org.name), type: "success" });
    news();
  });
