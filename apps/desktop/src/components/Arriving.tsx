import { useLayoutEffect, useRef, type HTMLAttributes } from "react";
import { slip } from "../motion";

/**
 * Something that turns up while you look slips in from above. With `still` it was already there
 * when the page came in, and moves with it.
 */
export function Arriving({ still, ...rest }: HTMLAttributes<HTMLDivElement> & { still: boolean }) {
  const element = useRef<HTMLDivElement>(null);
  const quiet = useRef(still);
  useLayoutEffect(() => {
    if (!quiet.current) slip(element.current, { y: -12 });
  }, []);
  return <div {...rest} ref={element} data-glide="" />;
}

/** False until the page has been drawn once. */
export function useSettled(): () => boolean {
  const settled = useRef(false);
  useLayoutEffect(() => {
    // Strict mode runs effects twice, which here comes to the same.
    settled.current = true;
  }, []);
  return () => settled.current;
}
