//! Compiles and runs `port-sdk/tests/sdk_test.c` as C and as C++.

mod common;

use std::path::Path;
use std::process::Command;

fn run(compiler: &str, args: &[&str]) {
    let dir = common::TempDir::new();
    let binary = dir.0.join("sdk_test");
    let built = Command::new(compiler)
        .args(args)
        .args(["-Wall", "-Wextra", "-Wpedantic", "-Werror"])
        .args(["-fsanitize=address,undefined", "-o"])
        .arg(&binary)
        .arg(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../port-sdk/tests/sdk_test.c"))
        .status()
        .unwrap();
    assert!(built.success());
    let ran = Command::new(&binary)
        .env("UNLOCKD_RUNTIME_DIR", dir.0.join("runtime"))
        .status()
        .unwrap();
    assert!(ran.success());
}

#[test]
fn sdk_follows_the_contract_in_c99() {
    run("cc", &["-std=c99"]);
}

#[test]
fn sdk_follows_the_contract_in_cpp17() {
    run("c++", &["-x", "c++", "-std=c++17"]);
}
