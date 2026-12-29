//! The native side of the desktop app. It stays thin: everything it knows about games and
//! achievements passes through from the daemon as JSON. See `docs/IPC.md`.

pub mod app;
mod daemon;
mod ipc;
mod layer;
pub mod overlay;

/// The bundled pages and the configuration, shared by both programs.
fn context() -> tauri::Context {
    let mut context = tauri::generate_context!();
    allow_mock_images(&mut context);
    context
}

/// Badges of a mock server come from this computer. Nothing else may be added this way.
fn allow_mock_images(context: &mut tauri::Context) {
    use tauri::utils::config::{Csp, CspDirectiveSources};
    let Some(host) = std::env::var("UNLOCKD_RA_HOST")
        .ok()
        .and_then(|h| loopback_origin(&h))
    else {
        return;
    };
    if let Some(Csp::DirectiveMap(csp)) = &mut context.config_mut().app.security.csp
        && let Some(CspDirectiveSources::Inline(images)) = csp.get_mut("img-src")
    {
        images.push(' ');
        images.push_str(&host);
    }
}

fn loopback_origin(host: &str) -> Option<String> {
    let url = url::Url::parse(host).ok()?;
    let local = match url.host()? {
        url::Host::Ipv4(ip) => ip.is_loopback(),
        url::Host::Ipv6(ip) => ip.is_loopback(),
        url::Host::Domain(name) => name == "localhost",
    };
    (local && url.scheme() == "http").then(|| url.origin().ascii_serialization())
}

#[cfg(test)]
mod tests {
    use super::loopback_origin;

    #[test]
    fn only_this_computer_can_serve_mock_images() {
        assert_eq!(
            loopback_origin("http://127.0.0.1:8099/x").as_deref(),
            Some("http://127.0.0.1:8099")
        );
        assert!(loopback_origin("http://localhost:1").is_some());
        for other in [
            "http://example.org",
            "https://127.0.0.1",
            "http://127.0.0.1.example.org",
            "http://localhost:1; script-src *",
            "",
        ] {
            assert_eq!(loopback_origin(other), None, "{other}");
        }
    }
}
