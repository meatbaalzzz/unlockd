//! The few sentences the daemon shows the user, and only ever in notifications.

use std::env;

use unlockd_types::{Challenge, Language, RaGame, Toast, ToastKind};

fn spanish(language: Language) -> bool {
    match language {
        Language::Es => true,
        Language::En => false,
        Language::System => ["LC_ALL", "LC_MESSAGES", "LANG"]
            .iter()
            .find_map(|v| env::var(v).ok().filter(|v| !v.is_empty()))
            .is_some_and(|v| v.starts_with("es")),
    }
}

/// For `daemon.status`, whose warnings are in English.
pub fn undelivered(count: u32) -> String {
    let (subject, them) = match count {
        1 => ("1 achievement has".into(), "it is"),
        _ => (format!("{count} achievements have"), "they are"),
    };
    format!(
        "{subject} not reached RetroAchievements yet. Keep Unlockd running until {them} \
         delivered, or the progress is lost."
    )
}

pub fn connected(language: Language, ra: &RaGame, unlocked: u32, total: u32) -> Toast {
    Toast {
        kind: ToastKind::Connected,
        title: ra.title.clone(),
        description: if spanish(language) {
            format!("{unlocked} de {total} logros desbloqueados")
        } else {
            format!("{unlocked} of {total} achievements unlocked")
        },
        points: None,
        badge_url: ra.icon_url.clone(),
        game: Some(ra.title.clone()),
    }
}

pub fn mastery(language: Language, ra: &RaGame) -> Toast {
    Toast {
        kind: ToastKind::Mastery,
        title: ra.title.clone(),
        description: if spanish(language) {
            "Todos los logros desbloqueados"
        } else {
            "Every achievement unlocked"
        }
        .into(),
        points: None,
        badge_url: ra.icon_url.clone(),
        game: Some(ra.title.clone()),
    }
}

pub fn preview_challenge(language: Language) -> Challenge {
    let (title, description) = if spanish(language) {
        ("Sin tocar el suelo", "Llega a la salida sin caerte")
    } else {
        ("Feet Off the Floor", "Reach the exit without falling")
    };
    Challenge {
        id: 0,
        title: title.into(),
        description: description.into(),
        badge_url: String::new(),
    }
}

pub fn preview(language: Language) -> Toast {
    let (title, description) = if spanish(language) {
        ("Primer paso", "Así se verán tus logros")
    } else {
        ("First steps", "This is how your achievements will look")
    };
    Toast {
        kind: ToastKind::Achievement,
        title: title.into(),
        description: description.into(),
        points: Some(10),
        badge_url: None,
        game: Some("Unlockd".into()),
    }
}
