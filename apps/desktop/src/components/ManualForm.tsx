import { Button, SegmentedControl, TextField } from "@unlockd/ui";
import { useRef, useState, type FormEvent } from "react";
import { CONSOLES } from "../client/consoles";
import type { Game, Kind, NewGame } from "../client/types";
import { useI18n } from "../i18n";
import { useApp, useTask } from "../state/context";
import { ErrorNotice } from "./Notice";
import { PathField } from "./PathField";
import { Select } from "./Select";

const KINDS: readonly Kind[] = ["recomp", "decomp", "port", "unknown"];

export function ManualForm({ onAdded }: { onAdded: (game: Game) => void }) {
  const { t } = useI18n();
  const app = useApp();
  const name = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [missing, setMissing] = useState(false);
  const [rom, setRom] = useState<string | null>(null);
  const [program, setProgram] = useState<string | null>(null);
  const [console, setConsole] = useState("");
  const [kind, setKind] = useState<Kind>("unknown");
  const task = useTask(async (game: NewGame) => {
    const added = await app.add(game);
    setText("");
    setRom(null);
    setProgram(null);
    onAdded(added);
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) {
      setMissing(true);
      name.current?.focus();
      return;
    }
    void task.run({
      name: text.trim(),
      kind,
      ...(rom ? { rom } : {}),
      ...(program ? { executable: program } : {}),
      ...(console ? { console_id: Number(console) } : {}),
    });
  };

  return (
    <form className="form" onSubmit={submit} noValidate>
      <TextField
        ref={name}
        data-autofocus=""
        label={t("manual.name")}
        value={text}
        spellCheck={false}
        error={missing ? t("manual.name.missing") : undefined}
        onChange={(event) => {
          setText(event.currentTarget.value);
          setMissing(false);
        }}
      />
      <div className="form__pair">
        <Select
          label={t("manual.console")}
          value={console}
          onValueChange={setConsole}
          options={[{ value: "", label: t("manual.console.none") }, ...CONSOLES.map(([id, label]) => ({ value: String(id), label }))]}
        />
        <div className="field">
          <span className="field__label" aria-hidden="true">{t("manual.kind")}</span>
          <SegmentedControl
            label={t("manual.kind")}
            value={kind}
            onValueChange={setKind}
            options={KINDS.map((value) => ({ value, label: t(`kind.${value}`) }))}
          />
        </div>
      </div>
      <PathField label={t("manual.rom")} hint={t("manual.rom.hint")} pickTitle={t("manual.rom.pick")} value={rom} onChange={setRom} />
      <PathField label={t("manual.program")} hint={t("manual.program.hint")} pickTitle={t("manual.program.pick")} value={program} onChange={setProgram} />
      {task.error ? <ErrorNotice error={task.error} /> : null}
      <div className="form__actions">
        <Button type="submit" variant="primary" busy={task.busy}>{t("manual.submit")}</Button>
      </div>
    </form>
  );
}
