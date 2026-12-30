import { useI18n } from "../i18n";

/** Who you are on RetroAchievements. Not in the rail until there is something to see. */
export function Profile() {
  const { t } = useI18n();
  return (
    <div className="profile">
      <h1 tabIndex={-1}>{t("profile.title")}</h1>
    </div>
  );
}
