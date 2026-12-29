use std::path::Path;

fn main() {
    let vendor = Path::new("vendor/rcheevos");
    let mut build = cc::Build::new();
    build
        .include(vendor.join("include"))
        .include(vendor.join("src"))
        .define("RC_DISABLE_LUA", None)
        .warnings(false)
        // Absurd numbers in an answer overflow ints in the parsers; make them wrap.
        .flag_if_supported("-fwrapv")
        .file("shim/shim.c");
    for dir in ["src", "src/rapi", "src/rcheevos", "src/rhash"] {
        for entry in std::fs::read_dir(vendor.join(dir)).expect("vendored rcheevos") {
            let path = entry.expect("vendored rcheevos").path();
            if path.extension().is_some_and(|e| e == "c") {
                build.file(path);
            }
        }
    }
    build.compile("unlockd_rcheevos");
    println!("cargo:rerun-if-changed=vendor");
    println!("cargo:rerun-if-changed=shim");
}
