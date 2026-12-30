//! Consoles, and which of them RetroAchievements has sets for.
//!
//! Ids come from `rc_consoles.h` in rcheevos, which also lists systems without any set.
//! The supported flag follows `active` in `config/systems.php` of RetroAchievements' own
//! website (github.com/RetroAchievements/RAWeb). The one difference is Wii: that file only
//! seeds development databases and predates the public launch of Wii sets in March 2026.

use unlockd_types::Console;

struct Entry {
    id: u32,
    name: &'static str,
    supported: bool,
    /// Lowercase, letters and digits only.
    aliases: &'static [&'static str],
}

const fn yes(id: u32, name: &'static str, aliases: &'static [&'static str]) -> Entry {
    Entry {
        id,
        name,
        supported: true,
        aliases,
    }
}

const fn no(id: u32, name: &'static str, aliases: &'static [&'static str]) -> Entry {
    Entry {
        id,
        name,
        supported: false,
        aliases,
    }
}

/// Id 0 is `RC_CONSOLE_UNKNOWN`: a system RetroAchievements does not even number.
const TABLE: &[Entry] = &[
    yes(1, "Mega Drive", &["genesis", "md", "segagenesis"]),
    yes(2, "Nintendo 64", &["n64"]),
    yes(
        3,
        "Super Nintendo",
        &[
            "snes",
            "superfamicom",
            "sfc",
            "supernintendoentertainmentsystem",
        ],
    ),
    yes(4, "Game Boy", &["gb"]),
    yes(5, "Game Boy Advance", &["gba"]),
    yes(6, "Game Boy Color", &["gbc"]),
    yes(7, "NES", &["nintendoentertainmentsystem", "famicom", "fc"]),
    yes(8, "PC Engine", &["turbografx16", "tg16", "pce"]),
    yes(9, "Sega CD", &["megacd"]),
    yes(10, "Sega 32X", &["32x"]),
    yes(11, "Master System", &["sms", "segamastersystem"]),
    yes(12, "PlayStation", &["ps1", "psx", "psone", "playstation1"]),
    yes(13, "Atari Lynx", &["lynx"]),
    yes(14, "Neo Geo Pocket", &["ngp", "ngpc", "neogeopocketcolor"]),
    yes(15, "Game Gear", &["gg", "segagamegear"]),
    yes(16, "GameCube", &["gc", "gcn", "ngc", "nintendogamecube"]),
    yes(17, "Atari Jaguar", &["jaguar"]),
    yes(18, "Nintendo DS", &["ds", "nds"]),
    yes(19, "Wii", &["nintendowii"]),
    no(20, "Wii U", &["nintendowiiu"]),
    yes(21, "PlayStation 2", &["ps2"]),
    no(22, "Xbox", &["ogxbox", "originalxbox"]),
    yes(23, "Magnavox Odyssey 2", &["odyssey2"]),
    yes(24, "Pokemon Mini", &["pokemini"]),
    yes(25, "Atari 2600", &["2600"]),
    no(26, "MS-DOS", &["dos"]),
    yes(27, "Arcade", &["mame"]),
    yes(28, "Virtual Boy", &["vb"]),
    yes(29, "MSX", &["msx2"]),
    no(30, "Commodore 64", &["c64"]),
    yes(33, "SG-1000", &[]),
    no(35, "Amiga", &[]),
    no(36, "Atari ST", &[]),
    yes(37, "Amstrad CPC", &["cpc"]),
    yes(38, "Apple II", &[]),
    yes(39, "Saturn", &["segasaturn"]),
    yes(40, "Dreamcast", &["dc", "segadreamcast"]),
    yes(41, "PlayStation Portable", &["psp"]),
    no(42, "Philips CD-i", &["cdi"]),
    yes(43, "3DO", &["3dointeractivemultiplayer"]),
    yes(44, "ColecoVision", &[]),
    yes(45, "Intellivision", &[]),
    yes(46, "Vectrex", &[]),
    yes(47, "PC-8800", &["pc88"]),
    no(48, "PC-9800", &["pc98"]),
    yes(49, "PC-FX", &[]),
    no(50, "Atari 5200", &["5200"]),
    yes(51, "Atari 7800", &["7800"]),
    no(52, "Sharp X68000", &["x68k"]),
    yes(53, "WonderSwan", &["wonderswancolor"]),
    yes(56, "Neo Geo CD", &[]),
    yes(57, "Fairchild Channel F", &["channelf"]),
    no(59, "ZX Spectrum", &[]),
    no(62, "Nintendo 3DS", &["3ds", "n3ds"]),
    yes(63, "Watara Supervision", &["supervision"]),
    no(65, "TIC-80", &[]),
    yes(69, "Mega Duck", &[]),
    no(70, "Zeebo", &[]),
    yes(71, "Arduboy", &[]),
    yes(72, "WASM-4", &[]),
    yes(73, "Arcadia 2001", &[]),
    yes(74, "Interton VC 4000", &[]),
    yes(75, "Elektor TV Games Computer", &[]),
    yes(76, "PC Engine CD", &["turbografxcd", "pcecd"]),
    yes(77, "Atari Jaguar CD", &["jaguarcd"]),
    yes(78, "Nintendo DSi", &["dsi"]),
    yes(80, "Uzebox", &[]),
    yes(81, "Famicom Disk System", &["fds"]),
    no(82, "PlayStation 3", &["ps3"]),
    no(0, "Xbox 360", &["x360"]),
    no(0, "Xbox One", &["xone"]),
    no(0, "Nintendo Switch", &["switch", "nx"]),
    no(0, "PlayStation 4", &["ps4"]),
    no(0, "PlayStation Vita", &["psvita", "vita"]),
    no(0, "PC", &["windows", "win32"]),
];

pub fn by_id(id: u32) -> Option<Console> {
    TABLE
        .iter()
        .find(|e| id != 0 && e.id == id)
        .map(|e| Console {
            id,
            name: e.name.into(),
        })
}

/// Understands the spellings launchers use, such as `snes`, `og xbox` or `x360`. A name
/// that is not in the table is kept, with id 0.
pub fn by_name(name: &str) -> Option<Console> {
    let key = squash(name);
    if key.is_empty() {
        return None;
    }
    let known = TABLE
        .iter()
        .find(|e| squash(e.name) == key || e.aliases.contains(&key.as_str()));
    Some(match known {
        Some(e) => Console {
            id: e.id,
            name: e.name.into(),
        },
        None => Console {
            id: 0,
            name: name.trim().into(),
        },
    })
}

/// Our name for a console the web API calls something like `SNES/Super Famicom`.
pub fn familiar(name: &str) -> String {
    name.split('/')
        .filter_map(by_name)
        .find(|c| c.id != 0)
        .map_or_else(|| name.trim().into(), |c| c.name)
}

/// `None` when the console is not in the table, so nobody can tell.
pub fn has_sets(console: &Console) -> Option<bool> {
    TABLE
        .iter()
        .find(|e| e.id == console.id && (e.id != 0 || e.name == console.name))
        .map(|e| e.supported)
}

/// Lowercase letters and digits only, for comparing names written by different people.
pub fn squash(s: &str) -> String {
    s.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn launcher_spellings_map_to_retroachievements_ids() {
        for (name, id) in [
            ("snes", 3),
            ("n64", 2),
            ("og xbox", 22),
            ("ps2", 21),
            ("PS1", 12),
            ("GameCube", 16),
        ] {
            assert_eq!(by_name(name).unwrap().id, id, "{name}");
        }
        assert_eq!(by_name("  "), None);
    }

    #[test]
    fn double_names_become_one() {
        assert_eq!(familiar("SNES/Super Famicom"), "Super Nintendo");
        assert_eq!(familiar("Genesis/Mega Drive"), "Mega Drive");
        assert_eq!(familiar("Something/New"), "Something/New");
    }

    #[test]
    fn numbered_consoles_without_sets_are_not_supported() {
        for name in ["x360", "og xbox", "switch", "ps3", "wii u", "3ds", "pc"] {
            assert_eq!(has_sets(&by_name(name).unwrap()), Some(false), "{name}");
        }
        assert_eq!(has_sets(&by_name("made up").unwrap()), None);
        assert_eq!(by_id(0), None);
        for name in ["snes", "n64", "ps2", "gamecube", "wii"] {
            assert_eq!(has_sets(&by_name(name).unwrap()), Some(true), "{name}");
        }
    }

    #[test]
    fn every_spelling_is_unique_and_normalised() {
        let mut seen = std::collections::HashSet::new();
        for e in TABLE {
            assert!(seen.insert(squash(e.name)), "{}", e.name);
            for a in e.aliases {
                assert_eq!(&squash(a), a);
                assert!(seen.insert(a.to_string()), "{a}");
            }
        }
    }
}
