//! A made-up player's collection, for demos and for what tests cannot see with one game.

use super::{MockAchievement, MockGame, MockServer, demo_game, now};

/// The achievement of the week.
pub const WEEKLY: u32 = 900_521;

/// Title, description and points. Each game takes a run of them, easiest first.
const IDEAS: &[(&str, &str, u32)] = &[
    ("First Light", "Leave the starting village", 2),
    ("Loose Change", "Pick up 50 coins", 3),
    ("Local Hero", "Help everyone in the first town", 5),
    ("Shortcut", "Find the path behind the waterfall", 5),
    ("Well Fed", "Fill the health bar completely", 5),
    ("Key Collector", "Open five locked doors", 5),
    ("Gone Fishing", "Catch one of every fish", 10),
    ("Night Shift", "Cross the mine without a lamp", 10),
    ("Halfway There", "Reach the second continent", 10),
    ("Untouched", "Defeat the third boss without being hit", 10),
    ("Full Pockets", "Carry 999 coins at once", 10),
    ("Old Friends", "Meet the ferryman again", 5),
    (
        "Speed Reader",
        "Finish the library in under two minutes",
        10,
    ),
    ("Cartographer", "Uncover the whole map", 25),
    ("No Refunds", "Buy everything in the last shop", 10),
    ("Second Wind", "Win a fight with one point of health", 10),
    ("The Long Way Round", "Reach the tower without the boat", 25),
    ("Curtain Call", "Finish the game", 25),
    (
        "Perfect Harvest",
        "Bring in a whole season without losses",
        25,
    ),
    ("Ghost Lap", "Beat the staff's best time", 25),
    ("Bare Hands", "Finish the game without buying anything", 50),
    (
        "Nothing Left to Prove",
        "Defeat every boss again, in a row",
        50,
    ),
    ("Glass Heart", "Finish the game without being hit", 100),
    (
        "The Hundredth Door",
        "Open what is behind the hundredth door",
        100,
    ),
];

/// Name, console, players, achievements and how many of those the player has.
const GAMES: &[(&str, u32, u32, usize, usize)] = &[
    ("Lantern of Ossel", 3, 18_420, 24, 15),
    ("Copper Canyon Rally", 2, 6_310, 18, 18),
    ("Tidebreaker 3", 3, 9_204, 20, 3),
    ("The Clockwork Orchard", 2, 12_877, 24, 9),
    ("Moth Kingdom", 3, 3_145, 21, 21),
    ("Paper Comet", 1, 2_046, 16, 6),
    ("Gravel Saints", 12, 7_733, 22, 1),
    ("Hollow Harbor", 16, 1_518, 22, 0),
    ("Nine Lives of Juno", 5, 5_092, 16, 11),
    ("Salt and Signal", 2, 804, 14, 4),
    ("Bramble Express", 3, 401, 0, 0),
];

const COMMENTS: &[(&str, &str)] = &[
    ("okapi", "Save before the bridge. You will thank me later."),
    (
        "quietfern",
        "Took me three evenings, and I would do it again.",
    ),
    ("Tobias88", "The timer stops while the menu is open."),
    (
        "Ysolde",
        "Is this one still possible after the second chapter?\nI think I missed it.",
    ),
    ("lowtide", "Yes, come back at night."),
    (
        "Gustavo",
        "<b>Bold</b> of you to put this here & not warn anybody.",
    ),
    ("mothlight", "Mucho más fácil con la capa azul."),
];

const GAME_COMMENTS: &[(&str, &str)] = &[
    (
        "Marisol",
        "Best soundtrack on the console, and the set makes you hear all of it.",
    ),
    (
        "Rook",
        "Finally finished it. The last third is much harder than the rest.",
    ),
    ("bitbaker", "Which version does the set expect?"),
    ("Server", "Set revised: two achievements changed"),
    ("NeonHeron", "The one on the label, with the blue logo."),
    (
        "PaperTiger",
        "Empezad por los del primer mapa.\nLuego ya no se puede volver.",
    ),
];

fn id(game: usize, index: usize) -> u32 {
    900_200 + game as u32 * 100 + index as u32
}

/// [`demo_game`] and eleven more, which no port plays. One of them has no achievements.
pub fn collection() -> Vec<MockGame> {
    let others = GAMES.iter().enumerate().map(|(g, game)| {
        let &(title, console_id, players, size, _) = game;
        let achievements = (0..size).map(|i| {
            let (title, description, points) = IDEAS[i * IDEAS.len() / size];
            let share = i as f32 / (size - 1).max(1) as f32;
            MockAchievement {
                id: id(g, i),
                title: title.into(),
                description: description.into(),
                points,
                // Never true, and recognisable if it ever leaked.
                trigger: "0xH0000=1_0xH0000=2".into(),
                kind: match title {
                    "Curtain Call" => Some("win_condition".into()),
                    "First Light" | "Halfway There" => Some("progression".into()),
                    "Night Shift" | "Second Wind" => Some("missable".into()),
                    _ => None,
                },
                // From nearly everybody down to a handful of players.
                rarity: 96.0 * (-5.6 * share).exp(),
            }
        });
        MockGame {
            id: 9002 + g as u32,
            console_id,
            title: title.into(),
            hashes: vec![format!("{:032x}", 0xfeed_0000 + g)],
            players,
            achievements: achievements.collect(),
        }
    });
    std::iter::once(demo_game()).chain(others).collect()
}

impl MockServer {
    /// Gives the player of [`collection`] the unlocks of many months, and some comments.
    pub fn fill(&self) {
        const DAY: u64 = 86_400;
        for (g, &(_, _, _, size, unlocked)) in GAMES.iter().enumerate() {
            // Played one after the other, the first one in the list last.
            let start = now() - (g as u64 * 47 + 40) * DAY;
            for i in 0..unlocked {
                // An evening's worth at a time.
                let when = start + (i as u64 / 4) * 5 * DAY + (i as u64 % 4) * 1500;
                self.unlock_at(id(g, i), when, false);
                if g == 4 || (i + g) % 5 == 0 {
                    self.unlock_at(id(g, i), when + (i as u64 % 2) * 3 * DAY, true);
                }
            }
            // The first game has pages of them, and the last one none.
            for c in 0..[45, 4, 12, 1, 23][g % 5] * usize::from(size > 0) {
                let (user, text) = GAME_COMMENTS[(c + g) % GAME_COMMENTS.len()];
                let when = now() - (200 - c as u64 * 4) * DAY + g as u64 * 991;
                self.game_comment(9002 + g as u32, user, when, text);
            }
            for i in 0..size {
                let count = [3, 0, 7, 1, 45][(i + g) % 5];
                let first = now() - 300 * DAY;
                if count > 1 {
                    let text = "Description changed by the author";
                    self.comment(id(g, i), "Server", first, text);
                }
                for c in 0..count {
                    let (user, text) = COMMENTS[(c + i) % COMMENTS.len()];
                    let when = first + (c as u64 * 6 + 1) * DAY + i as u64 * 617;
                    self.comment(id(g, i), user, when, text);
                }
            }
        }
    }
}
