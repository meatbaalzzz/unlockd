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

- One signature: the **unlock**. A grey badge fills with colour from bottom to top in pixel
  steps (`steps()` ease), then settles with a small overshoot. Used for real unlocks, theme
  previews and the landing hero. Nowhere else.
- Navigation and modals: 180 to 260 ms, `power2.out`, opacity plus at most 12 px. The cover
  you click travels into the modal (GSAP Flip).
- No entrance animation on lists the user sees every day.
- `prefers-reduced-motion`: replace movement with 120 ms fades. `gsap.matchMedia` everywhere.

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

## Desktop app

- Left rail: Library, Integrations, Settings, plus the LED with one line of status at the bottom.
- **Onboarding** (3 steps, skippable): connect account, find games (Quiver or by hand), pick
  a notification.
- **Library**: cover grid. Under each cover, name and either progress (`12/96`) or the one
  thing it needs. A live session takes the top of the page.
- **Game modal**: hero art, progress, achievements as a badge grid with list view and
  filters (all, unlocked, locked). At the very bottom, "Unlink game" with confirmation that
  files are not touched.
- **Settings**: Account, Integrations, Appearance, Notifications (theme picker, live preview
  on a mock screen, position picker, opacity slider), Language, General, About.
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
