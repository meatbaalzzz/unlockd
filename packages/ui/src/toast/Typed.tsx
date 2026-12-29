import { Fragment } from "react";

const LONGEST_WORD = 18;

/** Text split into characters a timeline can reveal. Words only break when they could never fit. */
export function Typed({ text }: { text: string }) {
  const words = text.split(/\s+/).filter(Boolean);
  return words.map((word, i) => (
    <Fragment key={i}>
      {i > 0 ? " " : null}
      <span style={[...word].length > LONGEST_WORD ? undefined : { whiteSpace: "nowrap" }}>
        {[...word].map((char, j) => (
          <span key={j} data-part="char">{char}</span>
        ))}
      </span>
    </Fragment>
  ));
}
