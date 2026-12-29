import { Icon } from "@unlockd/ui";
import type { ReactNode } from "react";
import { useApp } from "../state/context";

/** A link that opens in the browser. */
export function External({ href, children, className = "" }: { href: string; children: ReactNode; className?: string }) {
  const { client } = useApp();
  return (
    <a
      href={href}
      className={`external ${className}`}
      onClick={(event) => {
        event.preventDefault();
        void client.transport.openLink(href);
      }}
      // A middle click would try to open it inside this window.
      onAuxClick={(event) => event.preventDefault()}
    >
      {children}
      <Icon name="external" size={14} />
    </a>
  );
}
