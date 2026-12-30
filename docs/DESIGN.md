# Unlockd design system

## Point of view

Letterboxd and Backloggd feel good because the covers do the talking and the chrome stays
quiet. Unlockd does the same with one addition: the **badge**. A 64 px square that is grey
until you earn it is the smallest, most loaded image in this hobby. It is our logo shape,
our grid unit and our one big animation: **grey turns to colour**. Spend boldness there and
keep everything else calm.

The second idea is the **power LED**. Unlockd is a daemon, so its state is always shown the
way a console shows it: one small light. Amber is standby, green is a live game.

## Tokens

| Token | Graphite (default) | Bone (light) | Use |
|---|---|---|---|
| `--bg` | `#14161B` | `#E9E6DF` | window |
| `--panel` | `#1C1F27` | `#F4F2ED` | cards, sidebar |
| `--raised` | `#262A34` | `#FFFFFF` | hover, inputs, menus |
| `--line` | `#333846` | `#CFCAC0` | hairlines |
| `--text` | `#ECE8DF` | `#1B1D22` | body |
| `--muted` | `#9BA0AE` | `#5C606B` | secondary |
| `--signal` | `#FF6B3D` | `#C8401A` | brand, primary action, focus. Translucent-orange controller plastic |
| `--on-signal` | `#1A0D07` | `#FFFFFF` | text on signal |
| `--live` | `#4ED08A` | `#1C7F4C` | connected game |
| `--standby` | `#F2B84B` | `#9A6500` | daemon idle, needs attention |
| `--gold` | `#F4C34E` | `#8F6400` | points, mastered set |
| `--danger` | `#FF5C7A` | `#B4213F` | destructive |

Signal appears once per view as a filled control. No purple, no gradients as decoration,
no glow, no glass.

**Type.** Archivo variable (width axis). Headings `wdth 125, wght 800`, tight leading, like
lettering on a console box. Body `wdth 100, wght 400/500`. Departure Mono only for numbers
that count something (points, frames, time) and code, never for headings or labels.
Scale: 12, 14, 16, 20, 28, 40, 64, 96. Sentence case everywhere.

**Shape.** Badges are square with 4 px radius. Covers 2:3 with 6 px. Panels 10 px. Buttons
6 px. Spacing in steps of 4. Depth comes from tone, not shadows, except the toast.

## Motion (GSAP)

Pages move with the browser's own animations, components with GSAP, on one curve. Everything moves like one object with a little weight: quick to answer, soft to stop. Four
gestures, shared through `packages/ui`, and nothing outside them:

| Gesture | For | Feel |
|---|---|---|
| **fade** | content replaced in place: tabs, filters, loaded data | 120 ms out, 200 ms in |
| **slip** | things with a place: pages, the rail, panels that open | 240 to 320 ms, `power3.out`, 16 px at most, from the side they live on |
| **pop** | things that appear on top: modals, menus, tooltips, chips | from 0.96, 220 ms, a small `back.out` |
| **press** | anything clickable, under the finger | 0.97, 90 ms |

- The signature stays the **unlock**: a grey badge fills with colour from bottom to top in pixel
  steps (`steps()` ease), then settles with a small overshoot. Only for real unlocks, theme
  previews and the landing hero.
- What you click travels: the cover into the game page, the badge into its dialog, and back.
- A page enters as one piece. A grid may stagger its first dozen items, 320 ms in total, the first
  time it is shown in a run, never when you come back to it.
- Any gesture can be interrupted by the next click. Nothing waits for an animation to end.
- Animate `transform` and `opacity` only. WebKitGTK repaints everything else.
- The focus ring is for the keyboard. After a click it stays away until Tab or the arrows move.
- `prefers-reduced-motion`: replace movement with 120 ms fades, sparkles with their still frame.

## Rarity

How many players have an achievement decides how it is displayed. It is the reason to look at a
badge twice, so it grows from nothing to a small spectacle. Frames and sparkles are pixel art on
the badge's own grid, never glow, blur or gradients.

| Tier | Players | Badge once unlocked |
|---|---|---|
| `common` | 50 % or more | plain |
| `uncommon` | 20 to 50 % | one-pixel frame |
| `rare` | 5 to 20 % | stepped frame with lit corners |
| `epic` | 1 to 5 % | the same, with a pixel glint that crosses it now and then |
| `legendary` | under 1 % | full pixel frame with sparkles |

- Each tier has a colour (`--tier-*`), AA against every surface in both appearances. Colour never
  travels alone: the tier is also written.
- A locked badge shows its tier in words and with a quiet mark, so that rare ones are tempting.
- Loops run only for what is on screen, at most a dozen at once, and stop when the window is
  hidden or another one is active: while you play, nothing here moves.
- **Completed**, every achievement of a set, is the top of the pyramid: gold pixel frame on the
  cover, sparkles, and one full celebration the moment it happens.
- Reward progress, never punish absence: no streaks that break, countdowns, nagging or fake scarcity.

## Notification themes

All six render the same `Toast` through one component, `<UnlockToast theme toast />`, used
by the overlay, the settings preview and the landing. Each has its own silhouette, type
treatment, enter and exit timeline, and optional synthesised WebAudio cue. They evoke an
era; they do not copy logos, icons, sounds or names.

| Id | Label | Evokes | Character |
|---|---|---|---|
| `unlockd` | Unlockd | ours | panel tone, badge fill animation, LED turns green |
| `trophy` | Living room '08 | HD console trophies | slim translucent pill that expands from its icon, thin type |
| `super16` | Super 16 | 16-bit RPG windows | dark blue box, bevelled light border, pixel type, text types on |
| `dmg` | Pocket | four-shade handheld | four olive shades, hard 1-bit shadow, `steps()` slide |
| `cart64` | Cartridge | 64-bit, moulded grey plastic | cartridge silhouette drops in and seats with a bounce |
| `arcade` | Arcade | CRT attract mode | black, scanlines, power-on line that opens vertically |

Themes keep their own colours regardless of app appearance. Text must stay legible at 0.3
opacity over any game: opacity applies to the background only, never to the text.

## Challenges in progress

An achievement you can fail stays in a corner while you are at it, and leaves when you earn it or
lose it. It is a companion, not an announcement: smaller than a notification, quiet, and still.

- One component, `<ChallengeTray>`, in the six themes. It follows the notification's unless you
  choose another.
- Three amounts: the badge, its name, or all of it. By default the name, in the bottom right corner.
- It slips in and out from its edge. When one leaves, the rest close the gap.
- In the corner of a notification, it moves aside for as long as that one lasts.
- Nothing loops, counts or sounds. Losing a challenge is never announced.

## Sound

Every cue is levelled to the same loudness, so that one volume serves all six. **Adaptive sound**
turns down only the game, by 12 dB, which sounds like about half, and brings it back slowly.

## Desktop app

- Left rail: Library, Profile, Integrations, Settings, plus the LED with one line of status at the
  bottom. It folds to icons (button and Ctrl+B) and remembers it.
- **Onboarding** (3 steps, skippable): connect account, find games (Quiver or by hand), pick
  a notification.
- **Pictures of a game**: its own cover and hero; else the box and the screens from
  RetroAchievements, with a web API key; else painted. A box keeps its own shape: never cut, and
  never padded with a blur. The screens go whole and side by side, because one of them stretched
  across the window shows its pixels.
- **Library**: cover grid. Under each cover, name and either progress (`12/96`) or the one
  thing it needs. A live session takes the top of the page.
- **Game page**: a full page with a way back, not a dialog. Hero art, progress, what is within
  reach, achievements as a badge grid with list view, filters and order. At the very bottom,
  "Unlink game" with confirmation that files are not touched. The same page, without files and
  play, shows any game of your profile. Where the community switch is on, the page ends with who
  mastered it last and what people say about it.
- **Achievement dialog**: opens on a badge. Large badge, tier, how many have it, when you got it;
  then, where the community switch is on, recent unlocks and comments in tabs, loaded when
  seen. Complete without them. Arrows walk the set.
- **Profile**: who you are on RetroAchievements, the games closest to completion, your rarest
  badges in a showcase, every game and every unlock by day. Needs a web API key, asked for once,
  with an explanation of where it is; without it the page still shows what the token allows.
- **Settings**: Account (with the web API key), Integrations, Appearance, Notifications, Language, General, About.
- **Notifications** is a studio: the preview on a mock screen is the page, and the options live in a
  panel on the right that slips in and out without covering it. Three tabs: notification,
  challenges, sound. Every change shows in the preview at once.
- Be honest about support. A game whose port does not speak the contract says "This port
  doesn't share its memory yet" and links to how to ask for it. Never imply it works.

## Landing

Audience: people who already collect RetroAchievements and have just discovered recomps.
They distrust hype. Speak like someone from the forum, precisely.

- H1: **Achievements for games that left the emulator.** / **Logros para los juegos que salieron del emulador.**
- The first screen shows the unlock happening, not a description of it.
- Sections: hero; pick your notification (interactive, all six themes); how it works;
  what works today (honest table); for port developers (the actual C calls); questions.
- No fake numbers, testimonials, logos or "trusted by". No third-party game art or
  characters: badges are our own pixel art. State clearly that Unlockd is alpha, casual
  mode only, open source, and not affiliated with RetroAchievements. Do not mention or quote
  private conversations with RetroAchievements staff.

## Voice

Plain verbs, second person, short sentences. Spanish uses "tú". No emojis, no exclamation
marks, no arrows as decoration. Errors say what happened and what to do next.
