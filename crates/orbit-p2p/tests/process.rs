//! El módulo en su propio proceso, como lo usa Orbit.

use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use orbit_p2p::{Catalogue, Limits, Open, Playback, PROCESS_ARG};

const LIMITS: Limits = Limits {
    upload_bytes_per_second: 100_000,
    disk_bytes: 2_000_000_000,
};

fn program() -> PathBuf {
    let name = format!("examples/modulo{}", std::env::consts::EXE_SUFFIX);
    let tests = std::env::current_exe().unwrap();
    tests
        .ancestors()
        .map(|folder| folder.join(&name))
        .find(|program| program.exists())
        .expect("cargo test compila el ejemplo")
}

async fn refusal(open: &Open, limits: Limits) -> String {
    let parent = tempfile::tempdir().unwrap();
    let folder = parent.path().join("p2p");
    let answer = Playback::start(&program(), open, &folder, limits, |_| {}).await;
    assert!(!folder.exists(), "deja archivos");
    answer.err().expect("no debía reproducirse")
}

#[tokio::test]
async fn refuses_what_is_not_a_hash() {
    // Un magnet entero, una dirección o una ruta no son un hash: el
    // hash lo saca la interfaz y el módulo solo acepta eso, con el
    // archivo y los trackers que diga el Add-on.
    for bad in [
        "magnet:?xt=urn:btih:08ada5a7a6183aae1e09d831df6748d566095a10",
        "https://webtorrent.io/torrents/sintel.torrent",
        "/tmp/sintel.torrent",
        "08ada5a7",
        "",
    ] {
        let message = refusal(&Open::new(bad), LIMITS).await;
        assert!(message.contains("hash válido"), "{bad}: {message}");
    }
}

#[tokio::test]
async fn refuses_what_does_not_fit() {
    let catalogue = Catalogue::load();
    let work = catalogue.works().next().unwrap();
    let limits = Limits {
        disk_bytes: work.bytes - 1,
        ..LIMITS
    };
    let message = refusal(&Open::new(&work.info_hash), limits).await;
    assert!(message.contains("límite de espacio"), "{message}");
}

/// Si Orbit se cae mientras se busca a alguien, el módulo no queda suelto.
#[test]
fn ends_when_orbit_disappears() {
    let folder = tempfile::tempdir().unwrap();
    let catalogue = Catalogue::load();
    let work = catalogue.works().next().unwrap();
    let mut module = Command::new(program())
        .arg(PROCESS_ARG)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .spawn()
        .unwrap();
    let request = serde_json::json!({
        "info_hash": work.info_hash,
        "file_index": null,
        "filename": null,
        "trackers": [],
        "folder": folder.path(),
        "limits": LIMITS,
    });
    let mut input = module.stdin.take().unwrap();
    writeln!(input, "{request}").unwrap();
    drop(input);
    let deadline = Instant::now() + Duration::from_secs(10);
    while module.try_wait().unwrap().is_none() {
        assert!(Instant::now() < deadline, "sigue en marcha");
        thread::sleep(Duration::from_millis(50));
    }
    assert_eq!(std::fs::read_dir(folder.path()).unwrap().count(), 0);
}
