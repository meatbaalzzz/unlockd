import { Switch } from "@unlockd/ui";
import { useState } from "react";
import { ManualForm } from "../components/ManualForm";
import { Notice } from "../components/Notice";
import { QuiverPicker, useQuiver } from "../components/QuiverPicker";
import { useI18n } from "../i18n";
import { useApp, useAppState } from "../state/context";

export function Integrations() {
  const { t } = useI18n();
  const app = useApp();
  const quiver = useQuiver();
  const sync = useAppState((s) => s.settings?.quiver.auto_sync ?? false);
  const [added, setAdded] = useState<string | null>(null);
  return (
    <div className="column">
      <h1 tabIndex={-1}>{t("integrations.title")}</h1>
      <section className="block" aria-labelledby="quiver-title">
        <h2 id="quiver-title">{t("quiver.title")}</h2>
        <p className="block__lead">{t("quiver.body")}</p>
        <QuiverPicker quiver={quiver} />
        {quiver.scan?.found ? (
          <Switch
            label={t("quiver.sync")}
            description={t("quiver.sync.note")}
            checked={sync}
            onCheckedChange={(auto_sync) => app.change({ quiver: { auto_sync } })}
          />
        ) : null}
      </section>
      <section className="block" aria-labelledby="manual-title">
        <h2 id="manual-title">{t("manual.title")}</h2>
        <p className="block__lead">{t("manual.body")}</p>
        {added ? <Notice live title={t("manual.done", { name: added })} /> : null}
        <ManualForm onAdded={(game) => setAdded(game.name)} />
      </section>
    </div>
  );
}
