import { useEffect } from "react";
import { External } from "../components/External";
import { GameHead } from "../components/GameHead";
import { GameTalk } from "../components/GameTalk";
import { SetSection } from "../components/SetSection";
import { useI18n } from "../i18n";
import { LINKS } from "../links";
import { useApp, useAppState } from "../state/context";

/** A game of your profile that is not on the shelf: the same page, without files and without playing. */
export function RaGame({ gameId, title }: { gameId: number; title: string }) {
  const { t } = useI18n();
  const { loadRaSet } = useApp();
  const loaded = useAppState((s) => s.raSets[gameId]);
  const played = useAppState((s) => s.profileGames?.value?.find((g) => g.ra.game_id === gameId) ?? null);
  const round = useAppState((s) => s.round);
  useEffect(() => void loadRaSet(gameId), [loadRaSet, gameId, round]);
  return (
    <article className="game">
      <GameHead name={title} gameId={gameId} art={null} set={loaded?.value ?? null} waiting={loaded?.state !== "error"} facts={[played?.console.name]}>
        <div className="game__actions"><External href={LINKS.game(gameId)}>{t("game.onRa")}</External></div>
      </GameHead>
      <div className="game__body" data-glide="">
        <SetSection loaded={loaded} none={null} unknown={t("game.none.empty")} onRetry={() => void loadRaSet(gameId, true)} />
        <GameTalk gameId={gameId} ready={Boolean(loaded?.value) || loaded?.state === "error"} />
      </div>
    </article>
  );
}
