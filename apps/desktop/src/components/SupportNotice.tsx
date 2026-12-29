import { Button } from "@unlockd/ui";
import { useEffect, useState } from "react";
import type { Game } from "../client/types";
import { useI18n } from "../i18n";
import { LINKS, portRequest } from "../links";
import { useApp } from "../state/context";
import { External } from "./External";
import { Notice } from "./Notice";

/** Says plainly when a game cannot unlock anything, and what would change that. */
export function SupportNotice({ game }: { game: Game }) {
  const { t } = useI18n();
  const { client } = useApp();
  const [copied, setCopied] = useState(false);
  const request = portRequest(game);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2500);
    return () => clearTimeout(timer);
  }, [copied]);

  const console = game.console?.name ?? "";
  if (game.support === "unsupported") {
    return <Notice title={t("support.unsupported.title")}><p>{t("support.unsupported.body", { console })}</p></Notice>;
  }
  if (game.support === "unknown") {
    return <Notice title={t("support.unknown.title")}><p>{t("support.unknown.body")}</p></Notice>;
  }
  if (game.support !== "waiting") return null;
  return (
    <Notice tone="attention" title={t("support.waiting.title")}>
      <p>{game.ra ? t("support.waiting.body.set") : t("support.waiting.body.console", { console })}</p>
      <div className="ask">
        <Button
          size="sm"
          onClick={() => void client.transport.copy(request).then(() => setCopied(true), () => setCopied(false))}
        >
          <span role="status">{copied ? t("common.copied") : t("support.waiting.copy")}</span>
        </Button>
        <External href={LINKS.contract}>{t("support.waiting.contract")}</External>
      </div>
      <details className="ask__text">
        <summary>{t("support.waiting.show")}</summary>
        <p>{t("support.waiting.hint")}</p>
        <pre lang="en" tabIndex={0}>{request}</pre>
      </details>
    </Notice>
  );
}
