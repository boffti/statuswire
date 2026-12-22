import { useEffect, useState } from "react";

// True once the element is within a screen of being seen, and from then on: a section's reads wait for it.
export function useNear() {
  const [el, ref] = useState<HTMLElement | null>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!el || near) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setNear(true), { rootMargin: "100% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [el, near]);
  return [ref, near] as const;
}
