import { Button, Icon, IconButton, TextField } from "@unlockd/ui";
import { useRef, useState, type FormEvent } from "react";
import { useI18n } from "../i18n";
import { LINKS } from "../links";
import { useApp, useTask } from "../state/context";
import { External } from "./External";
import { ErrorNotice } from "./Notice";

/** Where to paste the web API key. The daemon checks it with RetroAchievements before keeping it. */
export function WebKeyForm({ onDone, onCancel }: { onDone?: () => void; onCancel?: () => void }) {
  const { t } = useI18n();
  const app = useApp();
  const task = useTask(app.setWebKey);
  const field = useRef<HTMLInputElement>(null);
  const [missing, setMissing] = useState(false);
  const [visible, setVisible] = useState(false);
  const rejected = task.error?.code === "auth_failed";

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const key = field.current?.value.trim() ?? "";
    setMissing(!key);
    if (key && (await task.run(key))) onDone?.();
    else field.current?.select();
  };

  return (
    <form className="form" onSubmit={(event) => void submit(event)} noValidate>
      <TextField
        ref={field}
        label={t("webkey.label")}
        name="web-key"
        type={visible ? "text" : "password"}
        // It is not the password of the account, and nobody should offer to fill it in as one.
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        hint={t("webkey.note")}
        error={missing ? t("webkey.missing") : rejected ? t("webkey.rejected") : undefined}
        onChange={() => {
          setMissing(false);
          if (task.error) task.reset();
        }}
        suffix={
          <IconButton
            size="sm"
            label={visible ? t("webkey.hide") : t("webkey.show")}
            icon={<Icon name={visible ? "eye-off" : "eye"} />}
            onClick={() => setVisible(!visible)}
          />
        }
      />
      {task.error && !rejected ? <ErrorNotice error={task.error} /> : null}
      <div className="form__actions">
        <Button type="submit" busy={task.busy}>{t("webkey.save")}</Button>
        {onCancel ? <Button variant="quiet" onClick={onCancel}>{t("common.cancel")}</Button> : null}
        <External href={LINKS.settings}>{t("webkey.open")}</External>
      </div>
    </form>
  );
}
