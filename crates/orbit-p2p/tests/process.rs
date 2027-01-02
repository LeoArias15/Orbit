//! El módulo en su propio proceso, como lo usa Orbit.

use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use orbit_p2p::{Catalogue, Limits, Playback, PROCESS_ARG};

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

async fn refusal(info_hash: &str, limits: Limits) -> String {
    let parent = tempfile::tempdir().unwrap();
    let folder = parent.path().join("p2p");
    let answer = Playback::start(&program(), info_hash, &folder, limits).await;
    assert!(!folder.exists(), "deja archivos");
    answer.err().expect("no debía reproducirse")
}

#[tokio::test]
async fn refuses_everything_outside_the_catalogue() {
    for unverified in [
        "0123456789abcdef0123456789abcdef01234567",
        "magnet:?xt=urn:btih:08ada5a7a6183aae1e09d831df6748d566095a10",
        "https://webtorrent.io/torrents/sintel.torrent",
        "/tmp/sintel.torrent",
        "",
    ] {
        let message = refusal(unverified, LIMITS).await;
        assert!(
            message.contains("nadie ha comprobado"),
            "{unverified}: {message}"
        );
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
    let message = refusal(&work.info_hash, limits).await;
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
