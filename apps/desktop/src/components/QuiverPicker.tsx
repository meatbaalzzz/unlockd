import { Button, Icon } from "@unlockd/ui";
import { useEffect, useMemo, useState } from "react";
import { Cover } from "../art/Cover";
import type { ApiError } from "../client/client";
import type { QuiverScan } from "../client/types";
import { useI18n } from "../i18n";
import { useApp, useAppState, useTask } from "../state/context";
import { ErrorNotice, Notice } from "./Notice";
import { Path } from "./PathField";

export interface Quiver {
  scan: QuiverScan | null;
  busy: boolean;
  error: ApiError | null;
  look(): void;
  choose(): void;
}

/** Looks for Quiver on mount, and again on request or in a folder of the user's choice. */
export function useQuiver(): Quiver {
  const app = useApp();
  const { t } = useI18n();
  const [scan, setScan] = useState<QuiverScan | null>(null);
  const saved = useAppState((s) => s.settings?.quiver.path ?? null);
  const task = useTask(async (path?: string) => setScan(await app.detectQuiver(path)));
  const { run } = task;
  // Only the first time: the folder saved later is one we have just looked in.
  useEffect(() => void run(saved ?? undefined), []);
  return {
    scan,
    busy: task.busy,
    error: task.error,
    look: () => void run(saved ?? undefined),
    choose: () => void (async () => {
      const path = await app.client.transport.pick("folder", t("quiver.choose.title"));
      if (!path) return;
      const found = await app.detectQuiver(path).catch(() => null);
      if (found?.found) app.change({ quiver: { path } });
      await run(path);
    })(),
  };
}

export function QuiverPicker({ quiver, onImported }: { quiver: Quiver; onImported?: () => void }) {
  const { t } = useI18n();
  const app = useApp();
  const { scan } = quiver;
  const inLibrary = useAppState((s) => s.games);
  const games = useMemo(
    // Newest facts first: something may have been imported or unlinked since the scan.
    () => [...(scan?.games ?? [])].sort((a, b) => Number(a.already_added) - Number(b.already_added) || Number(b.installed) - Number(a.installed)),
    [scan],
  );
  const open = games.filter((g) => !g.already_added);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [imported, setImported] = useState(0);
  useEffect(() => setChosen(new Set(open.filter((g) => g.installed).map((g) => g.id))), [scan]);
  const task = useTask(async () => {
    const added = await app.importQuiver([...chosen]);
    setImported(added.length);
    quiver.look();
    onImported?.();
  });

  if (quiver.error) return <ErrorNotice error={quiver.error} onRetry={quiver.look} />;
  if (!scan) return <p className="muted" role="status">{t("quiver.searching")}</p>;
  if (!scan.found) {
    return (
      <Notice title={t("quiver.missing.title")} actions={<Button size="sm" onClick={quiver.choose}>{t("quiver.choose")}</Button>}>
        <p>{t("quiver.missing.body")}</p>
      </Notice>
    );
  }

  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
  };
  const all = chosen.size === open.length;

  return (
    <div className="picker">
      <div className="picker__bar">
        <p className="picker__found">
          {t("quiver.found")} {scan.path ? <Path path={scan.path} /> : null}
        </p>
        <Button size="sm" variant="quiet" busy={quiver.busy} icon={<Icon name="refresh" size={16} />} onClick={quiver.look}>{t("quiver.rescan")}</Button>
      </div>
      {imported > 0 ? <Notice live title={t("quiver.imported", { n: imported })} /> : null}
      {games.length === 0 ? <p className="muted">{t("quiver.none")}</p> : null}
      {games.length > 0 && open.length === 0 ? <p className="muted">{t("quiver.all")}</p> : null}
      {games.length > 0 ? (
        <fieldset className="picker__games">
          <legend className="u-visually-hidden">{t("quiver.pick")}</legend>
          {games.map((game) => {
            const added = game.already_added || (inLibrary?.some((g) => g.source === "quiver" && g.name === game.name) ?? false);
            return (
              <label key={game.id} className="picker__game" data-added={added ? "" : undefined}>
                <input type="checkbox" checked={!added && chosen.has(game.id)} disabled={added} onChange={() => toggle(game.id)} />
                <Cover name={game.name} src={game.art.capsule} />
                <span className="picker__mark" aria-hidden="true"><Icon name="check" size={16} /></span>
                <span className="picker__name">{game.name}</span>
                <span className="picker__note">
                  {added ? t("quiver.added") : game.installed ? game.console?.name ?? t("need.unknown") : t("quiver.notInstalled")}
                </span>
              </label>
            );
          })}
        </fieldset>
      ) : null}
      {task.error ? <ErrorNotice error={task.error} /> : null}
      {open.length > 0 ? (
        <div className="form__actions">
          <Button variant="primary" disabled={chosen.size === 0} busy={task.busy} onClick={() => void task.run()}>
            {chosen.size === 0 ? t("quiver.import.zero") : t("quiver.import", { n: chosen.size })}
          </Button>
          <Button variant="quiet" onClick={() => setChosen(new Set(all ? [] : open.map((g) => g.id)))}>
            {all ? t("quiver.selectNone") : t("quiver.selectAll")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
