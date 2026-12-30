export const REPO = "https://github.com/meatbaalzzz/unlockd";
export const CONTRACT = `${REPO}/blob/main/docs/CONTRACT.md`;
export const SDK = `${REPO}/tree/main/port-sdk`;
export const ISSUES = `${REPO}/issues`;

/**
 * Always the newest published release. If there is ever none, set it to null: every primary button
 * then goes to the repository and the page says there is no release. With a URL, the
 * buttons, the note under them and the structured data offer the download.
 */
export const DOWNLOAD_URL: string | null = `${REPO}/releases/latest`;

export type Lang = "en" | "es";
