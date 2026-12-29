import { Badge, BADGES, Button, Wordmark } from "@unlockd/ui";
import { useEffect, useRef, useState } from "react";
import { LoginForm } from "../components/LoginForm";
import { ManualForm } from "../components/ManualForm";
import { Notice } from "../components/Notice";
import { PositionPicker, Preview, ThemePicker } from "../components/notifications";
import { QuiverPicker, useQuiver } from "../components/QuiverPicker";
import { useI18n } from "../i18n";
import { useApp, useAppState } from "../state/context";

const STEPS = ["account", "games", "toast"] as const;

export function Onboarding({ onDone }: { onDone: () => void }) {
  const { t } = useI18n();
  const app = useApp();
  const [index, setIndex] = useState(0);
  const step = STEPS[index]!;
  const account = useAppState((s) => s.account);
  const overlay = useAppState((s) => s.settings?.overlay);
  const count = useAppState((s) => s.games?.length ?? 0);
  const quiver = useQuiver();
  const title = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (moved.current) title.current?.focus();
    moved.current = true;
  }, [index]);

  const [added, setAdded] = useState<string | null>(null);
  const byHand = quiver.scan?.found === false;

  const finish = () => {
    app.change({ onboarded: true });
    void app.flush();
    onDone();
  };
  const next = () => (index < STEPS.length - 1 ? setIndex(index + 1) : finish());
  const settled = step === "account" ? account !== null : step === "games" ? count > 0 : true;

  return (
    <main className="onboarding" data-step={step}>
      <div className="onboarding__side">
        <Wordmark size={24} />
        <div className="onboarding__text">
          <p className="onboarding__step">{t("onboarding.step", { n: index + 1, total: STEPS.length })}</p>
          <h1 ref={title} tabIndex={-1}>{t(`onboarding.${step}.title`)}</h1>
          {step === "account" ? (
            <>
              <p>{t("onboarding.account.body")}</p>
              {account ? (
                <p className="onboarding__who"><Badge src={account.avatar_url} size={48} loading="eager" />{t("onboarding.account.done", { name: account.display_name })}</p>
              ) : (
                <LoginForm onDone={next} />
              )}
            </>
          ) : null}
          {step === "games" ? <p>{byHand ? t("onboarding.games.byHand") : t("onboarding.games.found")}</p> : null}
          {step === "toast" && overlay ? (
            <>
              <p>{t("onboarding.toast.body")}</p>
              <PositionPicker value={overlay.position} onValueChange={(position) => app.change({ overlay: { position } })} />
            </>
          ) : null}
        </div>
        <div className="onboarding__foot">
          {index > 0 ? <Button variant="quiet" onClick={() => setIndex(index - 1)}>{t("common.back")}</Button> : null}
          {settled ? (
            // One filled button per view: importing is the point of the second step until it is done.
            <Button variant="primary" onClick={next}>{step === "toast" ? t("onboarding.finish") : t("onboarding.next")}</Button>
          ) : (
            <Button variant="quiet" onClick={next}>{t("onboarding.skip")}</Button>
          )}
        </div>
      </div>
      <div className="onboarding__stage">
        {step === "account" ? <BadgeWall lit={account !== null} /> : null}
        {step === "games" ? (
          <div className={byHand ? "onboarding__games onboarding__games--manual" : "onboarding__games"}>
            <QuiverPicker quiver={quiver} />
            {added ? <Notice live title={t("manual.done", { name: added })} /> : null}
            {byHand ? <ManualForm onAdded={(game) => setAdded(game.name)} /> : null}
          </div>
        ) : null}
        {step === "toast" && overlay ? (
          <div className="onboarding__toast">
            <Preview overlay={overlay} />
            <ThemePicker value={overlay.theme} onValueChange={(theme) => app.change({ overlay: { theme } })} />
          </div>
        ) : null}
      </div>
    </main>
  );
}

/** Which badges are lit before there is an account to light them. */
const LIT = new Set([2, 9, 13, 20, 27, 34, 41]);

function BadgeWall({ lit }: { lit: boolean }) {
  return (
    <div className="badgewall" aria-hidden="true">
      {Array.from({ length: 63 }, (_, i) => (
        <Badge key={i} id={BADGES[(i * 11) % BADGES.length]!.id} size="100%" locked={!lit && !LIT.has(i)} />
      ))}
    </div>
  );
}
