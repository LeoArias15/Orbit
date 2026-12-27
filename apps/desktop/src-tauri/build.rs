fn main() {
    println!("cargo:rerun-if-env-changed=TMDB_API_KEY");
    tauri_build::build();
}
