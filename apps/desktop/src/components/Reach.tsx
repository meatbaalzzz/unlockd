import { percent } from "@unlockd/ui";
import type { AchievementSet } from "../client/types";
import { useI18n } from "../i18n";
import { withinReach } from "../state/set";
import { Art, useOpen } from "./Achievements";

/** From here on it is a countdown. */
const FEW = 5;

/** The next ones you could get: what you are missing and most people have. */
export function Reach({ set, live }: { set: AchievementSet; live: readonly number[] }) {
  const { t, lang } = useI18n();
  const next = withinReach(set.achievements, live);
  const open = useOpen(next, set.ra);
  if (next.length === 0) return null;
  const left = set.achievements.length - set.unlocked;
  return (
    <section className="set" aria-labelledby="reach-title">
      <div className="set__head">
        <h2 id="reach-title">{t("achievement.reach")}</h2>
        {left > 0 && left <= FEW ? <p className="gold">{t("achievement.reach.left", { n: left })}</p> : null}
      </div>
      <ul className="reach">
        {next.map((a) => (
          <li key={a.id}>
            <button
              type="button"
              className="reach__one u-press"
              data-achievement={a.id}
              onClick={(event) => open(a.id, event.currentTarget.firstElementChild)}
            >
              <Art a={a} size={64} live={live.includes(a.id)} />
              <span className="reach__text">
                <strong>{a.title}</strong>
                <span>{a.description}</span>
                <span className="reach__who">{a.unlocked ? t("achievement.unlocked") : t("achievement.rarity", { share: percent(a.rarity!, lang) })}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
