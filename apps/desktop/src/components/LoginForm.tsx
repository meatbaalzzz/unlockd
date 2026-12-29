import { Button, Icon, IconButton, TextField } from "@unlockd/ui";
import { useRef, useState, type FormEvent } from "react";
import { useI18n } from "../i18n";
import { LINKS } from "../links";
import { useApp, useTask } from "../state/context";
import { External } from "./External";
import { ErrorNotice } from "./Notice";

export function LoginForm({ onDone }: { onDone?: () => void }) {
  const { t } = useI18n();
  const app = useApp();
  const task = useTask(app.login);
  const username = useRef<HTMLInputElement>(null);
  const password = useRef<HTMLInputElement>(null);
  const [missing, setMissing] = useState<{ username?: boolean; password?: boolean }>({});
  const [visible, setVisible] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const name = username.current?.value.trim() ?? "";
    const secret = password.current?.value ?? "";
    setMissing({ username: !name, password: !secret });
    if (!name || !secret) {
      (name ? password : username).current?.focus();
      return;
    }
    if (await task.run(name, secret)) onDone?.();
    else password.current?.select();
  };

  return (
    <form className="form" onSubmit={(event) => void submit(event)} noValidate>
      <TextField
        ref={username}
        label={t("account.username")}
        name="username"
        autoComplete="username"
        autoCapitalize="off"
        spellCheck={false}
        error={missing.username ? t("account.username.missing") : undefined}
        onChange={() => setMissing((m) => ({ ...m, username: false }))}
      />
      <TextField
        ref={password}
        label={t("account.password")}
        name="password"
        type={visible ? "text" : "password"}
        autoComplete="current-password"
        hint={t("account.password.note")}
        error={missing.password ? t("account.password.missing") : undefined}
        onChange={() => setMissing((m) => ({ ...m, password: false }))}
        suffix={
          <IconButton
            size="sm"
            label={visible ? t("account.password.hide") : t("account.password.show")}
            icon={<Icon name={visible ? "eye-off" : "eye"} />}
            onClick={() => setVisible(!visible)}
          />
        }
      />
      {task.error ? <ErrorNotice error={task.error} /> : null}
      <div className="form__actions">
        <Button type="submit" variant="primary" busy={task.busy}>{t("account.login")}</Button>
        <External href={LINKS.register}>{t("account.create")}</External>
      </div>
    </form>
  );
}
