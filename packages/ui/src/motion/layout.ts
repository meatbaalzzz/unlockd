import { useEffect, useLayoutEffect } from "react";

/** useLayoutEffect that stays quiet on the server. */
export const useLayout = typeof window === "undefined" ? useEffect : useLayoutEffect;
