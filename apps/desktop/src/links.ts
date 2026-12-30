/** The only places outside the app a link may lead to. The native side checks them again. */
const PROJECT = "https://github.com/meatbaalzzz/unlockd";

export const LINKS = {
  project: PROJECT,
  issues: `${PROJECT}/issues`,
  contract: `${PROJECT}/blob/main/docs/CONTRACT.md`,
  sdk: `${PROJECT}/tree/main/port-sdk`,
  ra: "https://retroachievements.org",
  /** The web API key is in its Keys section. */
  settings: "https://retroachievements.org/settings",
  register: "https://retroachievements.org/createaccount.php",
  user: (name: string) => `https://retroachievements.org/user/${encodeURIComponent(name)}`,
  achievement: (id: number) => `https://retroachievements.org/achievement/${id}`,
  game: (id: number) => `https://retroachievements.org/game/${id}`,
} as const;

/** What a user can paste in a port's issue tracker. In English, which is what those projects read. */
export function portRequest(game: { name: string; project: string | null }): string {
  return `**RetroAchievements support through Unlockd**

Hi, and thank you for ${game.project ?? game.name}.

Would you consider letting players earn RetroAchievements in this port? Unlockd is an open source Linux app that evaluates the original achievement set outside the game. For that, it needs the port to publish a read-only copy of its emulated RAM in shared memory, once per emulated frame.

What it takes:

- One MIT licensed header, C99 and C++, without dependencies.
- Three calls: open once, publish at the end of every frame, close on exit. One more if the port loads save states.
- No network code, accounts or achievement logic in the port. While Unlockd is not running, publishing costs one atomic store.

If this is a decompilation without emulated RAM, it is more work: the port has to fill a buffer with the original memory layout.

The contract: ${LINKS.contract}
The header, with an example: ${LINKS.sdk}

If this does not fit the project, no problem. Thanks for reading.
`;
}
