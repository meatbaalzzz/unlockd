import { Button } from "@unlockd/ui";
import { useEffect, useRef } from "react";

/** The end of a list that goes on: it asks for more shortly before it is seen. The button is for whoever gets there first. */
export function Sentinel({ onReach, label, busy = false }: { onReach: () => void; label: string; busy?: boolean }) {
  const element = useRef<HTMLDivElement>(null);
  const reach = useRef(onReach);
  reach.current = onReach;
  useEffect(() => {
    if (busy || typeof IntersectionObserver === "undefined" || !element.current) return;
    const root = element.current.closest(".page");
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) reach.current();
    }, { root, rootMargin: "600px 0px" });
    observer.observe(element.current);
    return () => observer.disconnect();
  }, [busy]);
  return <div ref={element} className="sentinel"><Button size="sm" busy={busy} onClick={onReach}>{label}</Button></div>;
}
