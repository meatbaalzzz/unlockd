import { Badge, Button, Swap } from "@unlockd/ui";
import type { ReactNode } from "react";
import type { ApiError } from "../client/client";
import type { Comments as Page } from "../client/types";
import { useI18n } from "../i18n";
import { useDates } from "../screens/profile/dates";
import type { Loaded } from "../state/app";

/** What other players did and said. Only for screens that checked `community`. */

const DAY = 86_400_000;
const UNITS = [["day", DAY], ["hour", DAY / 24], ["minute", DAY / 1440]] as const;

/** Near things by how long ago, far ones by their date. */
export function When({ at }: { at: number }) {
  const { lang, date } = useI18n();
  const { short } = useDates();
  const ago = Math.max(0, Date.now() - at);
  const [unit, size] = UNITS.find(([, ms]) => ago >= ms) ?? UNITS[2];
  const text = ago >= 30 * DAY ? short(at) : new Intl.RelativeTimeFormat(lang, { numeric: "auto" }).format(-Math.floor(ago / size), unit);
  return <time dateTime={new Date(at).toISOString()} title={date(at)}>{text}</time>;
}

export const Face = ({ src }: { src: string }) => <Badge className="face" src={src} size={32} />;

/** One answer in each state it can be in. The ghost gives way in place, so nothing jumps. */
export function Answer<T>({ loaded, name, ghost, onRetry, children }: {
  loaded: Loaded<T> | null | undefined;
  /** What it is about: another one fades in. */
  name: string | number;
  ghost: ReactNode;
  onRetry: () => void;
  children: (value: T) => ReactNode;
}) {
  const { t } = useI18n();
  const value = loaded?.value ?? null;
  const phase = value !== null ? "ready" : loaded?.state === "error" ? "error" : "loading";
  return (
    <Swap id={`${name}.${phase}`}>
      {value !== null ? children(value) : loaded?.state === "error" ? <Failure error={loaded.error} onRetry={onRetry} /> : (
        <div role="status">
          <span className="u-visually-hidden">{t("common.loading")}</span>
          <div aria-hidden="true">{ghost}</div>
        </div>
      )}
    </Swap>
  );
}

export function Failure({ error, onRetry }: { error: ApiError; onRetry: () => void }) {
  const { t, error: explain } = useI18n();
  return (
    <div className="failure" role="alert">
      <p>{error.code === "auth_failed" ? t("webkey.rejected") : explain(error)}</p>
      <Button size="sm" onClick={onRetry}>{t("common.retry")}</Button>
    </div>
  );
}

/** Comments about an achievement or a game. They are other people's words: text, whatever they look like. */
export function Comments({ loaded, name, onLoad, onMore }: {
  loaded: Loaded<Page> | undefined;
  name: string | number;
  onLoad: () => void;
  onMore: () => void;
}) {
  const { t } = useI18n();
  return (
    <Answer
      loaded={loaded}
      name={name}
      onRetry={onLoad}
      ghost={<ul className="talk">{[92, 64, 78].map((width) => (
        <li key={width} className="talk__one talk__one--ghost"><i /><div><i /><i style={{ width: `${width}%` }} /></div></li>
      ))}</ul>}
    >
      {({ comments, next }) => comments.length === 0 ? <p className="muted">{t("achievement.comments.none")}</p> : (
        <>
          <ul className="talk">
            {comments.map(({ user, avatar_url, at, text }, i) => (
              <li key={`${user}.${at}.${i}`} className="talk__one">
                <Face src={avatar_url} />
                <div>
                  <p className="talk__who"><strong>{user}</strong> <When at={at} /></p>
                  <p className="talk__text">{text}</p>
                </div>
              </li>
            ))}
          </ul>
          {loaded?.state === "error" ? <Failure error={loaded.error} onRetry={next === null ? onLoad : onMore} />
            : next === null ? null
            : <Button className="talk__more" size="sm" busy={loaded?.state === "loading"} onClick={onMore}>{t("achievement.comments.more")}</Button>}
        </>
      )}
    </Answer>
  );
}
