fn main() {
    // The pages are built by `npm run build -w @unlockd/desktop`. Without them the Rust side
    // still compiles, so that it can be checked on its own.
    let pages = std::path::Path::new("../dist");
    if !pages.join("index.html").exists() {
        println!("cargo::warning=the pages are not built; the windows will be empty");
        std::fs::create_dir_all(pages).expect("apps/desktop is writable");
    }
    println!("cargo::rerun-if-changed=../dist");

    // Listing the commands puts each one behind a capability. See capabilities/.
    let commands = tauri_build::AppManifest::new().commands(&[
        "connect",
        "retry",
        "rpc",
        "pick",
        "open_link",
        "copy_text",
        "overlay_ready",
        "overlay_show",
        "overlay_hide",
        "overlay_sounding",
        "challenges_ready",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands))
        .expect("the Tauri configuration is valid");
}
