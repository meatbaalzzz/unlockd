import { linkCable, nothingLeft } from "../badges/data";
import { Badge } from "../badges/Badge";
import { BadgeUnlock } from "../badges/BadgeUnlock";
import { MARK } from "../brand/mark";
import type { PixelArt } from "../badges/pixels";
import type { Toast, ToastKind } from "../types";

const FALLBACK: Record<ToastKind, PixelArt> = {
  achievement: MARK,
  mastery: nothingLeft,
  connected: linkCable,
};

/** The badge of a toast, or our own art when the daemon sends none. */
export function ToastBadge({ toast, fill = false }: { toast: Toast; fill?: boolean }) {
  const source = toast.badge_url
    ? { src: toast.badge_url }
    : { art: FALLBACK[toast.kind] };
  return fill ? (
    <BadgeUnlock {...source} size="100%" loading="eager" />
  ) : (
    <Badge {...source} size="100%" loading="eager" />
  );
}
