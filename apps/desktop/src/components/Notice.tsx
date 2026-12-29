import type { ReactNode } from "react";
import type { ApiError } from "../client/client";
import { useI18n } from "../i18n";

export interface NoticeProps {
  /** `attention` has a mark at its side, `danger` too. Plain ones just inform. */
  tone?: "plain" | "attention" | "danger";
  title?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  /** Announce it when it appears. */
  live?: boolean;
  className?: string;
}

export function Notice({ tone = "plain", title, children, actions, live = false, className = "" }: NoticeProps) {
  return (
    <div className={`notice ${className}`} data-tone={tone} role={live ? (tone === "danger" ? "alert" : "status") : undefined}>
      <div className="notice__text">
        {title ? <p className="notice__title">{title}</p> : null}
        {children}
      </div>
      {actions ? <div className="notice__actions">{actions}</div> : null}
    </div>
  );
}

export function ErrorNotice({ error, title, onRetry }: { error: ApiError; title?: string; onRetry?: () => void }) {
  const { t, error: explain } = useI18n();
  return (
    <Notice
      tone="danger"
      live
      title={title ?? t("error.title")}
      actions={onRetry ? <button type="button" className="u-button" data-size="sm" data-variant="secondary" onClick={onRetry}>{t("common.retry")}</button> : null}
    >
      <p>{explain(error)}</p>
    </Notice>
  );
}
