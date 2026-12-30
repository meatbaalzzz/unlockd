import { Badge, CountUp, RarityBadge, Reveal, TierLabel, tierOf } from "@unlockd/ui";
import { useEffect, type MouseEvent, type ReactNode } from "react";
import type { Account, Profile } from "../../client/types";
import { useOpenBadge } from "../../components/BadgeButton";
import { useI18n } from "../../i18n";
import { useFade, useKept } from "../../nav";
import type { ShownItem } from "../../state/shown";
import { useDates } from "./dates";

/** Multiples of a badge's own 64 pixels where it can be, the rarest one first. */
const SIZES = [192, 128, 128, 96, 96] as const;
export const PLACES = SIZES.length;

/** Who you are, over the ledge where your badges stand. */
export function Room({ account, profile, children }: { account: Account; profile: Profile | null; children?: ReactNode }) {
  const { t, number } = useI18n();
  const dates = useDates();
  // The points climb when you come in, not when you come back from a game.
  const [been, setBeen] = useKept("been", false);
  // The count has taken its start already.
  useEffect(() => setBeen(true), []);
  const casual = profile?.softcore_points ?? account.softcore_points;
  const hardcore = profile?.points ?? account.points;
  // Somebody who only plays hardcore has nothing in the other one.
  const lead = casual > 0 || hardcore === 0 ? "casual" : "hardcore";
  const points = lead === "casual" ? casual : hardcore;
  const rank = profile?.rank ? t("profile.rank", { position: profile.rank.position, of: profile.rank.of }) : null;
  return (
    <div className="room">
      <header className="room__head" data-glide="">
        <Badge src={profile?.avatar_url ?? account.avatar_url} size={72} loading="eager" />
        <div className="room__who">
          <h1 tabIndex={-1}>{account.display_name}</h1>
          {profile?.motto ? <p className="room__motto">{profile.motto}</p> : null}
          {profile?.member_since ? <p className="muted">{t("profile.since", { date: dates.month(profile.member_since) })}</p> : null}
        </div>
        <div className="room__points">
          <p>
            <CountUp value={points} from={been ? points : 0} format={number} />{" "}
            {t(`account.${lead}`)}
          </p>
          {lead === "hardcore" ? (rank ? <p className="muted">{rank}</p> : null) : hardcore > 0 ? (
            <p className="muted">{[t("profile.hardcore", { n: hardcore }), rank].filter(Boolean).join(", ")}</p>
          ) : null}
        </div>
      </header>
      {children}
    </div>
  );
}

/** What is on the ledge. `pieces` is null while they are being looked for. */
export function Showcase({ pieces, note, label }: { pieces: readonly ShownItem[] | null; note: string; label: string }) {
  const open = useOpenBadge(pieces ?? []);
  const blank = (size: number, i: number) => (
    <li key={`blank-${i}`} className="piece" aria-hidden="true">
      <span className="piece__stand"><span className="piece__blank" style={{ width: size, height: size }} /></span>
    </li>
  );
  return (
    <section className="showcase" aria-label={label} aria-busy={!pieces}>
      {pieces && pieces.length > 0 ? (
        <Reveal as="ul" name="showcase" className="showcase__ledge" data-glide="">
          {SIZES.map((size, i) => {
            const piece = pieces[i];
            return piece ? <Piece key={i} piece={piece} size={size} onClick={open(piece.achievement.id)} /> : blank(size, i);
          })}
        </Reveal>
      ) : (
        <ul className="showcase__ledge" data-looking={pieces ? undefined : ""} data-glide="">{SIZES.map(blank)}</ul>
      )}
      {note ? <p className="showcase__note" role="status" data-glide="">{note}</p> : null}
    </section>
  );
}

/** One badge and its plaque. A rarer one that turns up later fades into its place. */
function Piece({ piece: { achievement, ra }, size, onClick }: { piece: ShownItem; size: number; onClick: (event: MouseEvent<HTMLElement>) => void }) {
  const { lang } = useI18n();
  const tier = tierOf(achievement.rarity);
  const button = useFade<HTMLButtonElement>(achievement.id);
  return (
    <li className="piece">
      <button ref={button} type="button" className="piece__button" onClick={onClick}>
        <span className="piece__stand"><RarityBadge key={achievement.id} tier={tier} src={achievement.badge_url} size={size} loading="eager" /></span>
        <strong className="piece__title">{achievement.title}</strong>
        <span className="piece__game">{ra.title}</span>
        <TierLabel tier={tier} lang={lang} rarity={achievement.rarity} />
      </button>
    </li>
  );
}
