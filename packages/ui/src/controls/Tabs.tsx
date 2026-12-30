import { useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { Swap } from "../motion/Swap";
import { useIndicator } from "./indicator";
import "./controls.css";

export interface TabOption<V extends string> {
  value: V;
  label: string;
  icon?: ReactNode;
  /** How many things are inside. */
  count?: number | null;
}

export interface TabsProps<V extends string> {
  /** Names the list of tabs. */
  label: string;
  tabs: readonly TabOption<V>[];
  value: V;
  onValueChange: (value: V) => void;
  /** The content of the current tab only. It slips in from the side its tab is on. */
  children?: ReactNode;
  className?: string;
}

/** Tab enters the list, arrow keys, Home and End move the choice. */
export function Tabs<V extends string>({ label, tabs, value, onValueChange, children, className }: TabsProps<V>) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const indicator = useIndicator(root, value);
  const at = tabs.findIndex((tab) => tab.value === value);
  const previous = useRef({ at, side: "right" as "left" | "right" });
  if (previous.current.at !== at) previous.current = { at, side: at > previous.current.at ? "right" : "left" };

  const move = (event: KeyboardEvent) => {
    const last = tabs.length - 1;
    const next = { ArrowRight: at === last ? 0 : at + 1, ArrowLeft: at <= 0 ? last : at - 1, Home: 0, End: last }[event.key];
    const tab = next === undefined ? undefined : tabs[next];
    if (!tab) return;
    event.preventDefault();
    // A dialog that walks its set with the arrows must not walk too.
    event.stopPropagation();
    onValueChange(tab.value);
    root.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next!]?.focus();
  };

  return (
    <div className={className ? `u-tabs ${className}` : "u-tabs"}>
      <div ref={root} role="tablist" aria-label={label} className="u-tabs__list" onKeyDown={move}>
        {tabs.map((tab) => {
          const current = tab.value === value;
          return (
            <button
              key={tab.value}
              type="button"
              role="tab"
              id={`${id}-${tab.value}`}
              aria-selected={current}
              aria-controls={children === undefined ? undefined : `${id}-panel`}
              tabIndex={current ? 0 : -1}
              className="u-tabs__tab"
              data-current={current ? "" : undefined}
              onClick={() => onValueChange(tab.value)}
            >
              {tab.icon}
              {tab.label}
              {tab.count == null ? null : <span className="u-tabs__count u-count">{tab.count}</span>}
            </button>
          );
        })}
        <span ref={indicator} className="u-tabs__indicator" aria-hidden="true" />
      </div>
      {children === undefined ? null : (
        <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${value}`} tabIndex={0} className="u-tabs__panel">
          <Swap id={value} from={previous.current.side}>{children}</Swap>
        </div>
      )}
    </div>
  );
}
