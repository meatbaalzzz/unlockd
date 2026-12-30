import { Button, Led } from "@unlockd/ui";
import type { Connection } from "../client/types";
import { useI18n } from "../i18n";
import { useApp } from "../state/context";

/** Nothing else can be shown until the daemon answers. */
export function DaemonDown({ connection }: { connection: Connection }) {
  const { t } = useI18n();
  const app = useApp();
  if (connection.state === "up") return null;
  return (
    <div className="down" role={connection.state === "starting" ? "status" : "alert"}>
      <Led state={connection.state === "starting" ? "standby" : "offline"} />
      <h1 tabIndex={-1}>{t(`daemon.${connection.state}.title`)}</h1>
      <p>{t(`daemon.${connection.state}.body`)}</p>
      {connection.state === "broken" ? <code>{connection.detail}</code> : null}
      {connection.state === "starting" ? null : <Button variant="primary" onClick={app.retry}>{t("daemon.start")}</Button>}
    </div>
  );
}
