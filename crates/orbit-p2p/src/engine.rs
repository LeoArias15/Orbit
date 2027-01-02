//! Descarga una obra del catálogo en el orden en que se ve.

use std::io::SeekFrom;
use std::net::SocketAddr;
use std::num::NonZeroU32;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{anyhow, Context};
use librqbit::limits::LimitsConfig;
use librqbit::{
    AddTorrent, AddTorrentOptions, DhtSessionConfig, ManagedTorrent, Session, SessionOptions,
};
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio::time::timeout;

use crate::catalogue::{Catalogue, Entry};
use crate::process::Limits;
use crate::server;

/// Personas a las que se conecta a la vez, como mucho.
const MAX_PEERS: usize = 40;
/// Lo que se espera a que alguien empiece a compartir.
const FIND_PEERS: Duration = Duration::from_secs(60);
/// El principio y el final bastan para que el reproductor entienda el archivo.
const EDGE: u64 = 64 * 1024;
const MEGABYTE: u64 = 1_000_000;

/// Dónde se buscan otras personas.
pub(crate) enum Network {
    Public,
    /// Solo estas direcciones, para las pruebas.
    #[cfg_attr(not(test), allow(dead_code))]
    Only(Vec<SocketAddr>),
}

/// Una reproducción en marcha. Al soltarla se detiene.
pub(crate) struct Engine {
    pub(crate) url: String,
    #[cfg_attr(not(test), allow(dead_code))]
    pub(crate) torrent: Arc<ManagedTorrent>,
    _session: Arc<Session>,
}

impl Engine {
    /// La única entrada: sin una obra comprobada no se abre ni una conexión.
    pub(crate) async fn start(
        catalogue: &Catalogue,
        info_hash: &str,
        folder: &Path,
        limits: Limits,
        network: Network,
    ) -> anyhow::Result<Self> {
        let entry = catalogue.find(info_hash).ok_or_else(|| {
            anyhow!("Orbit no reproduce este torrent: nadie ha comprobado su autor ni su licencia.")
        })?;
        check_space(entry, folder, limits)?;

        let (public, peers) = match network {
            Network::Public => (true, None),
            Network::Only(peers) => (false, Some(peers)),
        };
        let session = Session::new_with_opts(
            folder.to_owned(),
            SessionOptions {
                dht: public.then_some(DhtSessionConfig {
                    bootstrap_addrs: None,
                    port: None,
                    persistence: None,
                }),
                disable_trackers: !public,
                // Nadie entra: Orbit solo se conecta hacia fuera.
                listen: None,
                disable_local_service_discovery: true,
                persistence: None,
                peer_limit: Some(MAX_PEERS),
                ratelimits: LimitsConfig {
                    upload_bps: NonZeroU32::new(limits.upload_bytes_per_second.max(1)),
                    download_bps: None,
                },
                client_name_and_version: Some(concat!("Orbit ", env!("CARGO_PKG_VERSION")).into()),
                ..SessionOptions::default()
            },
        )
        .await
        .context("No se pudo iniciar el módulo P2P.")?;

        let torrent = session
            .add_torrent(
                AddTorrent::from_bytes(entry.torrent.clone()),
                Some(AddTorrentOptions {
                    only_files: Some(vec![entry.file_index]),
                    initial_peers: peers,
                    ..AddTorrentOptions::default()
                }),
            )
            .await
            .context("No se pudo abrir la película por P2P.")?
            .into_handle()
            .context("No se pudo abrir la película por P2P.")?;

        let edges = async {
            tokio::try_join!(
                read_edge(&torrent, entry, 0),
                read_edge(&torrent, entry, entry.work.bytes.saturating_sub(EDGE)),
            )
        };
        timeout(FIND_PEERS, edges)
            .await
            .map_err(|_| anyhow!("Ahora mismo nadie está compartiendo esta película."))?
            .context("Se detuvo la descarga por P2P.")?;

        let url = server::serve(Arc::clone(&torrent), entry.file_index).await?;
        Ok(Self {
            url,
            torrent,
            _session: session,
        })
    }
}

fn check_space(entry: &Entry, folder: &Path, limits: Limits) -> anyhow::Result<()> {
    let needed = entry.work.bytes;
    if needed > limits.disk_bytes {
        return Err(anyhow!(
            "Esta película ocupa {} MB y tu límite de espacio para P2P es de {} MB.",
            needed.div_ceil(MEGABYTE),
            limits.disk_bytes / MEGABYTE
        ));
    }
    let free = free_space(folder).context("No se pudo revisar el espacio en disco.")?;
    if needed > free {
        return Err(anyhow!(
            "No hay espacio en el disco: esta película necesita {} MB mientras la ves.",
            needed.div_ceil(MEGABYTE)
        ));
    }
    Ok(())
}

#[cfg(target_os = "linux")]
fn free_space(folder: &Path) -> anyhow::Result<u64> {
    let disk = rustix::fs::statvfs(folder)?;
    Ok(disk.f_bavail * disk.f_frsize)
}

#[cfg(windows)]
fn free_space(folder: &Path) -> anyhow::Result<u64> {
    use windows::core::HSTRING;
    use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;

    let mut free = 0;
    // SAFETY: los dos valores viven durante la llamada.
    unsafe { GetDiskFreeSpaceExW(&HSTRING::from(folder), Some(&mut free), None, None)? };
    Ok(free)
}

async fn read_edge(torrent: &Arc<ManagedTorrent>, entry: &Entry, start: u64) -> anyhow::Result<()> {
    let mut stream = Arc::clone(torrent).stream(entry.file_index).await?;
    stream.seek(SeekFrom::Start(start)).await?;
    let mut edge = vec![0; EDGE.min(entry.work.bytes) as usize];
    stream.read_exact(&mut edge).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::net::Ipv4Addr;

    use librqbit::spawn_utils::BlockingSpawner;
    use librqbit::{create_torrent, CreateTorrentOptions, ListenerOptions};
    use tempfile::TempDir;
    use tokio::io::AsyncWriteExt;
    use tokio::net::TcpStream;

    use super::*;
    use crate::catalogue::verify;

    const LIMITS: Limits = Limits {
        upload_bytes_per_second: 100_000,
        disk_bytes: 10_000_000,
    };

    /// Alguien que comparte una película propia, con un póster al lado.
    struct Sharer {
        video: Vec<u8>,
        info_hash: String,
        catalogue: Catalogue,
        address: SocketAddr,
        _session: Arc<Session>,
        _folder: TempDir,
    }

    async fn sharer() -> Sharer {
        let folder = tempfile::tempdir().unwrap();
        let films = folder.path().join("Prueba");
        fs::create_dir(&films).unwrap();
        let video: Vec<u8> = (0..3_000_000_u32)
            .map(|i| (i * 7 + i / 251) as u8)
            .collect();
        fs::write(films.join("pelicula.mp4"), &video).unwrap();
        fs::write(films.join("poster.jpg"), vec![1; 200_000]).unwrap();

        let session = Session::new_with_opts(
            folder.path().to_owned(),
            SessionOptions {
                dht: None,
                disable_local_service_discovery: true,
                listen: Some(ListenerOptions {
                    listen_addr: (Ipv4Addr::LOCALHOST, 0).into(),
                    ipv4_only: true,
                    ..ListenerOptions::default()
                }),
                ..SessionOptions::default()
            },
        )
        .await
        .unwrap();
        let options = CreateTorrentOptions {
            piece_length: Some(32 * 1024),
            ..CreateTorrentOptions::default()
        };
        let created = create_torrent(&films, options, &BlockingSpawner::new(1))
            .await
            .unwrap();
        let torrent = created.as_bytes().unwrap();
        let info_hash = created.info_hash().as_string();
        session
            .add_torrent(
                AddTorrent::from_bytes(torrent.clone()),
                Some(AddTorrentOptions {
                    overwrite: true,
                    output_folder: Some(films.to_string_lossy().into_owned()),
                    ..AddTorrentOptions::default()
                }),
            )
            .await
            .unwrap();
        let card = serde_json::json!({
            "infoHash": info_hash,
            "name": "Prueba",
            "author": "Orbit",
            "license": "CC0 1.0",
            "licenseUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
            "evidence": "https://example.org/",
            "evidenceNote": "Creada para esta prueba.",
            "publisher": "Orbit",
            "publisherUrl": "https://example.org/",
            "verifiedOn": "2026-12-26",
            "file": "pelicula.mp4",
            "bytes": video.len(),
        });
        Sharer {
            video,
            info_hash,
            catalogue: Catalogue::with(verify(&card.to_string(), &torrent).unwrap()),
            address: session.listen_addr().unwrap(),
            _session: session,
            _folder: folder,
        }
    }

    /// Pide un trozo como lo haría el reproductor.
    async fn request(url: &str, range: &str) -> (String, Vec<u8>) {
        let (host, path) = url
            .strip_prefix("http://")
            .unwrap()
            .split_once('/')
            .unwrap();
        let mut stream = TcpStream::connect(host).await.unwrap();
        let head = format!(
            "GET /{path} HTTP/1.1\r\nHost: {host}\r\nRange: {range}\r\nConnection: close\r\n\r\n"
        );
        stream.write_all(head.as_bytes()).await.unwrap();
        let mut answer = Vec::new();
        stream.read_to_end(&mut answer).await.unwrap();
        let end = answer.windows(4).position(|it| it == b"\r\n\r\n").unwrap() + 4;
        let body = answer.split_off(end);
        (String::from_utf8(answer).unwrap(), body)
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn plays_a_verified_work_and_nothing_else_in_it() {
        let sharer = sharer().await;
        let folder = tempfile::tempdir().unwrap();
        let engine = Engine::start(
            &sharer.catalogue,
            &sharer.info_hash,
            folder.path(),
            LIMITS,
            Network::Only(vec![sharer.address]),
        )
        .await
        .unwrap();

        // Saltar a la mitad, como al adelantar.
        let (head, body) = request(&engine.url, "bytes=1500000-1599999").await;
        assert!(head.starts_with("HTTP/1.1 206"), "{head}");
        assert!(head.contains("bytes 1500000-1599999/3000000"), "{head}");
        assert!(body == sharer.video[1_500_000..1_600_000]);
        let (_, body) = request(&engine.url, "bytes=0-").await;
        assert!(body == sharer.video);

        let (wrong, _) = request(&format!("{}0", engine.url), "bytes=0-").await;
        assert!(wrong.starts_with("HTTP/1.1 404"), "{wrong}");
        // Su sitio en el torrent depende del orden en que el disco da los archivos.
        let film = sharer.catalogue.find(&sharer.info_hash).unwrap().file_index;
        assert_eq!(engine.torrent.only_files(), Some(vec![film]));
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn never_contacts_anyone_for_an_unverified_torrent() {
        let sharer = sharer().await;
        let folder = tempfile::tempdir().unwrap();
        // El torrent existe y hay quien lo comparte, pero no está en el catálogo.
        let answer = Engine::start(
            &Catalogue::load(),
            &sharer.info_hash,
            folder.path(),
            LIMITS,
            Network::Only(vec![sharer.address]),
        )
        .await;
        assert!(answer.is_err());
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 0);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn respects_the_disk_limit() {
        let sharer = sharer().await;
        let folder = tempfile::tempdir().unwrap();
        let limits = Limits {
            disk_bytes: 2_999_999,
            ..LIMITS
        };
        let answer = Engine::start(
            &sharer.catalogue,
            &sharer.info_hash,
            folder.path(),
            limits,
            Network::Only(vec![sharer.address]),
        )
        .await;
        let message = answer.err().unwrap().to_string();
        assert!(message.contains("límite de espacio"), "{message}");
    }
}
