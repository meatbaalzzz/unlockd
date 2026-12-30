# Contributing to Unlockd

Anybody can propose a change. Only the maintainer, @meatbaalzzz, approves and merges, and
nobody pushes to `main` directly. This keeps one person responsible for what players install.

For anything larger than a small fix, open an issue first and wait for an answer. It saves you
work if the idea does not fit [the plan](docs/PLAN.md) (in Spanish). Security problems go
through [SECURITY.md](SECURITY.md), not through issues.

## Set up

You need Linux, stable Rust, a C compiler and Node.js 22 or newer. The desktop app also needs
the development files of WebKitGTK 4.1 and gtk-layer-shell.

```sh
npm ci && npm run build         # landing page and the web part of the app
cargo build                     # daemon, command line and app; needs the step above
```

## Test

Run what CI runs for the folders you touched:

```sh
cargo fmt --all --check
cargo clippy --all-targets --all-features -- -D warnings
cargo test --all-features
npm run typecheck && npm test && npm run build
```

**Tests never contact the real RetroAchievements service.** Use the mock server that comes with
the engine: `cargo run -p unlockd-engine --example mock-ra -- 8099`. Do not use a real account,
token or ROM in a test, not even your own.

## Propose a change

1. Fork the repository and create a branch from `main`.
2. Keep the pull request to one topic. Add a test when you change behaviour.
3. Write commits as [Conventional Commits](https://www.conventionalcommits.org): `feat(daemon):
   ...`, `fix(overlay): ...`, `docs: ...`. Say why in the body if it is not obvious.
4. Open the pull request and fill in the template. CI has to pass before it can be merged.

## RetroAchievements rules

RetroAchievements lets Unlockd exist under conditions. A change that breaks one of these is not
merged, however good it is:

- Casual mode only. No hardcore mode, no leaderboards, no hidden option for either.
- Achievement logic stays in memory during a session. It never reaches the disk, logs, IPC, the
  interface or this repository.
- Sets are downloaded again each session and used exactly as published. No conditions written
  by hand.
- Every request identifies itself as `Unlockd/<version>`.
- The password is never stored. Only the token and the optional web API key are, readable by their
  owner alone. The key never reaches a log, IPC or the interface.
- Unlockd does not read another program's memory. A port publishes its own, as described in
  [the memory contract](docs/CONTRACT.md).

Also leave out ROMs, extracted game data, and logos or art that belong to somebody else.

## Where things are

| Folder | Read first |
|---|---|
| `crates/`, `port-sdk/` | [docs/CONTRACT.md](docs/CONTRACT.md), [docs/IPC.md](docs/IPC.md) |
| `apps/`, `packages/ui/` | [docs/DESIGN.md](docs/DESIGN.md). Every visible text goes through i18n, in English and Spanish |
| `integrations/` | [integrations/snesrecomp/README.md](integrations/snesrecomp/README.md) |
| `packaging/` | [packaging/README.md](packaging/README.md) |

## Licence

Your contribution is published under the licence of the folder it is in: MIT for `port-sdk/`
and the adapters in `integrations/`, GPL-3.0 with the
[GSAP exception](LICENSE-EXCEPTION.md) for everything else.
