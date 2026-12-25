// As much of React as the page's own hooks need in a virtual tab (world.ts), where nothing is drawn: a component is a
// function that is run again when its state, or a store it reads, has changed.
type Cell = { x?: unknown; deps?: readonly unknown[]; undo?: (() => void) | void };
type Mounted = { cells: Cell[]; at: number; after: (() => void)[]; again: () => void };
let now: Mounted | undefined;
const cell = () => {
  const m = now!;
  return [(m.cells[m.at++] ??= {}), m] as const;
};
const differ = (a: readonly unknown[] | undefined, b: readonly unknown[] | undefined) => !a || !b || a.some((x, i) => !Object.is(x, b[i]));

export function useRef<T>(x: T) {
  const [c] = cell();
  return (c.x ??= { current: x }) as { current: T };
}
export function useState<T>(x: T) {
  const [c, m] = cell();
  const box = (c.x ??= { x }) as { x: T };
  const set = (to: T | ((was: T) => T)) => {
    box.x = typeof to === "function" ? (to as (was: T) => T)(box.x) : to;
    m.again();
  };
  return [box.x, set] as const;
}
export function useEffect(f: () => (() => void) | void, deps?: readonly unknown[]) {
  const [c, m] = cell();
  if (!differ(c.deps, deps)) return;
  c.deps = deps;
  m.after.push(() => {
    c.undo?.();
    c.undo = f();
  });
}
export function useSyncExternalStore<T>(subscribe: (f: () => void) => () => void, get: () => T): T {
  const x = get();
  const [c, m] = cell();
  c.x = { x, get }; // the newest get, as React does: it may be about another path than when this subscribed
  useEffect(
    () =>
      subscribe(() => {
        const last = c.x as { x: T; get: () => T };
        if (!Object.is(last.x, last.get())) m.again();
      }),
    [subscribe], // eslint-disable-line react-hooks/exhaustive-deps -- c and m stay the same
  );
  return x;
}

// Returns how to take it off the page.
export function mount(component: () => unknown): () => void {
  let on = true;
  const m: Mounted = {
    cells: [],
    at: 0,
    after: [],
    again() {
      if (!on) return;
      const outer = now;
      [now, m.at] = [m, 0];
      component();
      now = outer;
      for (const f of m.after.splice(0)) f();
    },
  };
  m.again();
  return () => {
    on = false;
    for (const c of m.cells) c.undo?.();
  };
}
