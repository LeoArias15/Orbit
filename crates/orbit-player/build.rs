//! En Linux libmpv está con las demás bibliotecas del sistema. En Windows la deja en
//! `target/libmpv` el guion `apps/desktop/src-tauri/windows/libmpv.sh`.

use std::env;
use std::path::Path;

fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    if env::var("CARGO_CFG_WINDOWS").is_ok() {
        let root = env::var("CARGO_MANIFEST_DIR").expect("la pone cargo");
        let folder = Path::new(&root).join("../../target/libmpv");
        println!("cargo:rustc-link-search=native={}", folder.display());
    }
}
