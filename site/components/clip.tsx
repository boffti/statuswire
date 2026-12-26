"use client";

// The motion in the bento (where.tsx): a card that draws an app plays like a short clip of that app, once each time it
// comes into view and again from its Play again button. Everything is laid out from the start and only shown in turn, so
// nothing on the page moves around a clip. With reduced motion, or in the full size, the finished picture is there at once.
import { Children, cloneElement, createContext, isValidElement, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";

const QUERY = "(prefers-reduced-motion: reduce)";
const watch = (cb: () => void) => {
  const m = matchMedia(QUERY);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
export const useStill = () => useSyncExternalStore(watch, () => matchMedia(QUERY).matches, () => false);

// Which play this is: 0 before the card was first seen, null outside a card.
const Run = createContext<number | null>(null);
export const ClipRun = Run.Provider;

// Counts plays of the element: one when enough of it is on screen, the next only after it has left the screen.
export function usePlays() {
  const [el, ref] = useState<HTMLElement | null>(null);
  const [run, setRun] = useState(0);
  const again = useCallback(() => setRun((n) => n + 1), []);
  useEffect(() => {
    if (!el) return;
    let away = true;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) away = true;
        else if (away && e.intersectionRatio >= 0.45) {
          away = false;
          again();
        }
      },
      { threshold: [0, 0.45] },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [el, again]);
  return { ref, run, again };
}

// How many of `marks` (milliseconds from the start) have passed. All of them when nothing should move.
export function useClip(marks: number[], ready = true): number {
  const run = useContext(Run);
  const still = useStill() || run === null;
  const [at, setAt] = useState({ run: 0, step: 0 });
  const key = marks.join();
  useEffect(() => {
    if (!run || !ready || still) return;
    const timers = key.split(",").map((ms, k) => setTimeout(() => setAt({ run, step: k + 1 }), Number(ms)));
    return () => timers.forEach(clearTimeout);
  }, [run, ready, still, key]);
  if (still) return marks.length;
  return at.run === run ? Math.min(at.step, marks.length) : 0;
}

// Classes for something that appears when `on`, and leaves at once when a clip starts again.
export const shown = (on: boolean, how = "translate-y-1") => (on ? "transition-[opacity,transform] duration-300 ease-out motion-reduce:transition-none" : cn("opacity-0", how));

// Text that comes in piece by piece from the moment it is `on`: letters as typed, or words as a model writes them.
// Strings inside `children` are split wherever they are; a component is left whole.
export function Written({ on, by, ms, children }: { on: boolean; by: "letter" | "word"; ms: number; children: React.ReactNode }) {
  const still = useStill();
  if (useContext(Run) === null || still) return children;
  return split(children, on, by === "word" ? /(?<=\s)/ : "", ms, { n: 0 });
}
// A typed letter is under the cursor for its own moment. A list item's bullet comes with its first word.
const LETTER = "animate-[written_1ms_linear_backwards,cursor_34ms_linear]";
const WORD = "animate-[written_1ms_linear_backwards]";
function split(node: React.ReactNode, on: boolean, at: RegExp | string, ms: number, count: { n: number }): React.ReactNode {
  const look = on ? (at === "" ? LETTER : WORD) : "opacity-0";
  return Children.map(node, (c) => {
    if (typeof c === "string" || typeof c === "number")
      return String(c)
        .split(at)
        .map((t, k) => (
          <span key={k} className={look} style={{ animationDelay: `${count.n++ * ms}ms` }}>
            {t}
          </span>
        ));
    if (!isValidElement<{ className?: string; children?: React.ReactNode }>(c) || !c.props.children) return c;
    const bullet = c.type === "li" ? { className: cn(c.props.className, look), style: { animationDelay: `${count.n * ms}ms` } } : undefined;
    return cloneElement(c, bullet, split(c.props.children, on, at, ms, count));
  });
}

// A channel's messages: each new one comes in at the bottom and pushes the others up to their place.
// The items carry data-on once they are shown.
export function Thread({ className, children }: { className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    const ul = ref.current;
    if (!ul) return;
    const items = ([...ul.children] as HTMLElement[]).filter((e) => e.offsetHeight);
    const end = (e: HTMLElement) => e.offsetTop + e.offsetHeight;
    const last = items.findLast((e) => e.dataset.on === "true") ?? items[0];
    ul.style.transform = last && last !== items.at(-1) ? `translateY(${end(items.at(-1)!) - end(last)}px)` : "";
  });
  return (
    <ul ref={ref} className={cn("transition-transform duration-300 ease-out motion-reduce:transition-none", className)}>
      {children}
    </ul>
  );
}
