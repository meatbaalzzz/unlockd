import { Button } from "@unlockd/ui";
import { useId } from "react";
import { useI18n } from "../i18n";
import { useApp } from "../state/context";

/** Shows the end of a path, which is the part that tells files apart. */
export function Path({ path }: { path: string }) {
  const cut = path.lastIndexOf("/", path.length - 2) + 1;
  return (
    <span className="path" title={path}>
      <span className="path__folder">{path.slice(0, cut)}</span>
      <span className="path__file">{path.slice(cut)}</span>
    </span>
  );
}

interface PathFieldProps {
  label: string;
  hint: string;
  pickTitle: string;
  value: string | null;
  onChange: (path: string | null) => void;
}

export function PathField({ label, hint, pickTitle, value, onChange }: PathFieldProps) {
  const { t } = useI18n();
  const { client } = useApp();
  const id = useId();
  const browse = async () => {
    const path = await client.transport.pick("file", pickTitle);
    if (path) onChange(path);
  };
  return (
    <div className="field" role="group" aria-labelledby={`${id}-label`} aria-describedby={`${id}-hint`}>
      <span className="field__label" id={`${id}-label`}>
        {label} <span className="field__optional">{t("common.optional")}</span>
      </span>
      <div className="pathfield">
        {value ? <Path path={value} /> : <span className="pathfield__empty">{t("game.files.none")}</span>}
        {value ? <Button size="sm" variant="quiet" onClick={() => onChange(null)}>{t("manual.clear")}</Button> : null}
        <Button size="sm" onClick={() => void browse()}>{value ? t("common.change") : t("common.browse")}</Button>
      </div>
      <span className="field__hint" id={`${id}-hint`}>{hint}</span>
    </div>
  );
}
