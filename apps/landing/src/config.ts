export const REPO = "https://github.com/meatbaalzzz/unlockd";
export const CONTRACT = `${REPO}/blob/main/docs/CONTRACT.md`;
export const SDK = `${REPO}/tree/main/port-sdk`;
export const ISSUES = `${REPO}/issues`;

/**
 * SWITCH HERE when there is something to download. While this is null every primary button
 * goes to the repository and the page says there is no release. Give it a URL and the
 * buttons, the note under them and the structured data change to a download.
 */
export const DOWNLOAD_URL: string | null = null;

export type Lang = "en" | "es";
