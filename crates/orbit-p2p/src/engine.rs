//! Descarga el video de un torrent en el orden en que se ve.
//!
//! El torrent llega de un Add-on: un hash, y si el Add-on lo sabe, qué
//! archivo es y por qué trackers se encuentra a quien lo comparte. Si
//! el hash es de una obra del catálogo comprobado, se usa el `.torrent`
//! que viene con Orbit y no hay que pedir la lista de archivos a nadie.
//! En los demás casos la lista se pide a las personas que lo comparten,
//! se elige el archivo y solo ese se descarga.

use std::collections::HashSet;
use std::io::SeekFrom;
use std::net::SocketAddr;
use std::num::NonZeroU32;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::{anyhow, Context};
use librqbit::limits::LimitsConfig;
use librqbit::{
    AddTorrent, AddTorrentOptions, DhtSessionConfig, ManagedTorrent, Session, SessionOptions,
};
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio::time::timeout;

use crate::catalogue::{is_video, Catalogue};
use crate::process::{Limits, Open, Status};
use crate::server;

/// Personas a las que se conecta a la vez, como mucho.
const MAX_PEERS: usize = 40;
/// Lo que se espera a que alguien pase la lista de archivos del torrent.
const FIND_METADATA: Duration = Duration::from_secs(120);
/// Lo que se espera a que alguien empiece a compartir el video.
const FIND_PEERS: Duration = Duration::from_secs(60);
/// Trackers que se aceptan de un Add-on, como mucho.
const MAX_TRACKERS: usize = 32;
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
    pub(crate) async fn start(
        catalogue: &Catalogue,
        open: &Open,
        folder: &Path,
        limits: Limits,
        network: Network,
        status: tokio::sync::mpsc::UnboundedSender<Status>,
    ) -> anyhow::Result<Self> {
        let started = Instant::now();
        let report = |phase: &str, peers, download_mbps, downloaded_bytes, total_bytes| {
            let _ = status.send(Status {
                phase: phase.to_owned(),
                peers,
                download_mbps,
                downloaded_bytes,
                total_bytes,
                elapsed_seconds: started.elapsed().as_secs(),
            });
        };
        report("metadata", None, 0.0, 0, 0);
        let info_hash = open.info_hash.to_lowercase();
        if info_hash.len() != 40 || !info_hash.bytes().all(|byte| byte.is_ascii_hexdigit()) {
            return Err(anyhow!("Ese torrent no tiene un hash válido."));
        }

        let (public, peers) = match network {
            Network::Public => (true, None),
            Network::Only(peers) => (false, Some(peers)),
        };
        let trackers = clean_trackers(&open.trackers, public);

        // Una obra comprobada trae su `.torrent` dentro de Orbit: se
        // sabe el archivo y su tamaño sin preguntar a nadie. Si el
        // Add-on pide otro archivo del mismo torrent, se sigue el
        // camino general y se elige de la lista que pasen los demás.
        let verified = catalogue
            .find(&info_hash)
            .filter(|entry| open.file_index.is_none() || open.file_index == Some(entry.file_index));
        if let Some(entry) = verified {
            check_space(entry.bytes, folder, limits)?;
        }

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

        let (torrent, file_index, bytes) = match verified {
            Some(entry) => {
                let torrent = session
                    .add_torrent(
                        AddTorrent::from_bytes(entry.torrent.clone()),
                        Some(AddTorrentOptions {
                            only_files: Some(vec![entry.file_index]),
                            initial_peers: peers,
                            trackers,
                            ..AddTorrentOptions::default()
                        }),
                    )
                    .await
                    .context("No se pudo abrir la película por P2P.")?
                    .into_handle()
                    .context("No se pudo abrir la película por P2P.")?;
                (torrent, entry.file_index, entry.bytes)
            }
            None => {
                // En pausa hasta saber qué archivo es: si no, empezaría
                // a bajar el torrent entero, paquete de serie incluido.
                let magnet = format!("magnet:?xt=urn:btih:{info_hash}");
                let heartbeat = {
                    let status = status.clone();
                    tokio::spawn(async move {
                        loop {
                            tokio::time::sleep(Duration::from_secs(1)).await;
                            let _ = status.send(Status {
                                phase: "metadata".to_owned(),
                                peers: None,
                                download_mbps: 0.0,
                                downloaded_bytes: 0,
                                total_bytes: 0,
                                elapsed_seconds: started.elapsed().as_secs(),
                            });
                        }
                    })
                };
                let added = timeout(
                    FIND_METADATA,
                    session.add_torrent(
                        AddTorrent::from_url(magnet),
                        Some(AddTorrentOptions {
                            paused: true,
                            initial_peers: peers,
                            trackers,
                            ..AddTorrentOptions::default()
                        }),
                    ),
                )
                .await
                .map_err(|_| {
                    anyhow!(
                        "Nadie está compartiendo esta fuente ahora mismo: no se pudo leer la lista de archivos del torrent en {} segundos.", FIND_METADATA.as_secs()
                    )
                })?
                .context("No se pudo abrir la película por P2P.");
                heartbeat.abort();
                let added = added?;
                let torrent = added
                    .into_handle()
                    .context("No se pudo abrir la película por P2P.")?;

                let files: Vec<(usize, String, u64)> = torrent.with_metadata(|metadata| {
                    metadata
                        .file_infos
                        .iter()
                        .enumerate()
                        .map(|(index, file)| {
                            (
                                index,
                                file.relative_filename
                                    .to_string_lossy()
                                    .replace('\\', "/"),
                                file.len,
                            )
                        })
                        .collect()
                })
                .context("No se pudo leer la lista de archivos del torrent.")?;
                let (file_index, bytes) = pick_file(&files, open)
                    .context("Este torrent no trae ningún video que Orbit pueda reproducir.")?;
                // El tamaño se sabe ahora, con la lista en la mano y
                // antes de bajar ni una parte del video.
                check_space(bytes, folder, limits)?;

                timeout(FIND_PEERS, torrent.wait_until_initialized())
                    .await
                    .map_err(|_| anyhow!("El torrent no llegó a arrancar."))?
                    .context("Se detuvo la descarga por P2P.")?;
                session
                    .update_only_files(&torrent, &HashSet::from([file_index]))
                    .await
                    .context("No se pudo elegir el video dentro del torrent.")?;
                session
                    .unpause(&torrent)
                    .await
                    .context("No se pudo arrancar la descarga por P2P.")?;
                (torrent, file_index, bytes)
            }
        };

        let poller = {
            let status = status.clone();
            let torrent = Arc::clone(&torrent);
            tokio::spawn(async move {
                loop {
                    let stats = torrent.stats();
                    let live = stats.live.as_ref();
                    let _ = status.send(Status {
                        phase: "downloading".to_owned(),
                        peers: live.map(|live| live.snapshot.peer_stats.live as u64),
                        download_mbps: live.map_or(0.0, |live| live.download_speed.mbps),
                        downloaded_bytes: stats
                            .file_progress
                            .get(file_index)
                            .copied()
                            .unwrap_or(stats.progress_bytes),
                        total_bytes: bytes,
                        elapsed_seconds: started.elapsed().as_secs(),
                    });
                    tokio::time::sleep(Duration::from_millis(500)).await;
                }
            })
        };
        let edges = async {
            tokio::try_join!(
                read_edge(&torrent, file_index, bytes, 0),
                read_edge(&torrent, file_index, bytes, bytes.saturating_sub(EDGE)),
            )
        };
        let edges = timeout(FIND_PEERS, edges)
            .await
            .map_err(|_| {
                let peers = torrent
                    .stats()
                    .live
                    .as_ref()
                    .map_or(0, |live| live.snapshot.peer_stats.live as u64);
                if peers == 0 {
                    anyhow!("Nadie está compartiendo esta fuente ahora mismo: no se encontró ningún peer en {} segundos.", FIND_PEERS.as_secs())
                } else {
                    anyhow!("Esta fuente va demasiado lenta: hay {peers} peers pero el video no llegó a arrancar en {} segundos.", FIND_PEERS.as_secs())
                }
            })
            .and_then(|result| result.context("Se detuvo la descarga por P2P."));
        poller.abort();
        edges?;
        report("ready", torrent.stats().live.as_ref().map(|live| live.snapshot.peer_stats.live as u64), 0.0, bytes.min(EDGE * 2), bytes);

        let url = server::serve(Arc::clone(&torrent), file_index).await?;
        Ok(Self {
            url,
            torrent,
            _session: session,
        })
    }
}

/// Qué archivo del torrent es el video: el que dice el Add-on, o el que
/// se llama como dice el Add-on, o el video más grande.
fn pick_file(files: &[(usize, String, u64)], open: &Open) -> Option<(usize, u64)> {
    if let Some(index) = open.file_index {
        if let Some((_, _, bytes)) = files.iter().find(|(at, _, bytes)| *at == index && *bytes > 0)
        {
            return Some((index, *bytes));
        }
    }
    if let Some(filename) = &open.filename {
        let wanted = base_name(filename).to_lowercase();
        let named = files
            .iter()
            .filter(|(_, name, bytes)| *bytes > 0 && base_name(name).to_lowercase() == wanted)
            .max_by_key(|(_, _, bytes)| *bytes);
        if let Some((index, _, bytes)) = named {
            return Some((*index, *bytes));
        }
    }
    files
        .iter()
        .filter(|(_, name, bytes)| *bytes > 0 && is_video(name))
        .max_by_key(|(_, _, bytes)| *bytes)
        .map(|(index, _, bytes)| (*index, *bytes))
}

fn base_name(path: &str) -> &str {
    path.rsplit(['/', '\\']).next().unwrap_or(path)
}

/// Los trackers de un Add-on, sin repetidos ni direcciones raras.
fn clean_trackers(trackers: &[String], public: bool) -> Option<Vec<String>> {
    if !public {
        return None;
    }
    let mut clean: Vec<String> = Vec::new();
    for tracker in trackers {
        let tracker = tracker.trim();
        let known = ["udp://", "http://", "https://", "ws://", "wss://"]
            .iter()
            .any(|scheme| tracker.starts_with(scheme));
        if known && tracker.len() <= 2048 && !clean.iter().any(|it| it == tracker) {
            clean.push(tracker.to_owned());
        }
        if clean.len() >= MAX_TRACKERS {
            break;
        }
    }
    (!clean.is_empty()).then_some(clean)
}

fn check_space(needed: u64, folder: &Path, limits: Limits) -> anyhow::Result<()> {
    if needed > limits.disk_bytes {
        return Err(anyhow!(
            "Esta película ocupa {} MB y tu límite de espacio para P2P es de {} MB. \
             Puedes subirlo en Add-ons.",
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

async fn read_edge(
    torrent: &Arc<ManagedTorrent>,
    file_index: usize,
    bytes: u64,
    start: u64,
) -> anyhow::Result<()> {
    let mut stream = Arc::clone(torrent).stream(file_index).await?;
    stream.seek(SeekFrom::Start(start)).await?;
    let mut edge = vec![0; EDGE.min(bytes) as usize];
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
            &Open::new(&sharer.info_hash),
            folder.path(),
            LIMITS,
            Network::Only(vec![sharer.address]),
            tokio::sync::mpsc::unbounded_channel().0,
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
    async fn plays_an_addon_torrent_that_is_not_in_the_catalogue() {
        let sharer = sharer().await;
        let folder = tempfile::tempdir().unwrap();
        // El catálogo que viene con Orbit no conoce este torrent: entra
        // solo con el hash y el nombre de archivo que daría un Add-on,
        // y la lista de archivos se pide a quien lo comparte.
        let open = Open {
            filename: Some("pelicula.mp4".into()),
            ..Open::new(&sharer.info_hash)
        };
        let engine = Engine::start(
            &Catalogue::load(),
            &open,
            folder.path(),
            LIMITS,
            Network::Only(vec![sharer.address]),
            tokio::sync::mpsc::unbounded_channel().0,
        )
        .await
        .unwrap();

        // Con cabecera Range, aunque sea desde el principio, es 206.
        let (head, body) = request(&engine.url, "bytes=0-").await;
        assert!(head.starts_with("HTTP/1.1 206"), "{head}");
        assert!(body == sharer.video);
        let film = sharer.catalogue.find(&sharer.info_hash).unwrap().file_index;
        assert_eq!(engine.torrent.only_files(), Some(vec![film]));
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn refuses_a_hash_that_is_not_a_hash() {
        let folder = tempfile::tempdir().unwrap();
        for bad in [
            "",
            "magnet:?xt=urn:btih:08ada5a7a6183aae1e09d831df6748d566095a10",
            "https://webtorrent.io/torrents/sintel.torrent",
            "/tmp/sintel.torrent",
            "08ada5a7",
        ] {
            let answer = Engine::start(
                &Catalogue::load(),
                &Open::new(bad),
                folder.path(),
                LIMITS,
                Network::Only(vec![]),
                tokio::sync::mpsc::unbounded_channel().0,
            )
            .await;
            let message = answer.err().unwrap().to_string();
            assert!(message.contains("hash válido"), "{bad}: {message}");
        }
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
            &Open::new(&sharer.info_hash),
            folder.path(),
            limits,
            Network::Only(vec![sharer.address]),
            tokio::sync::mpsc::unbounded_channel().0,
        )
        .await;
        let message = answer.err().unwrap().to_string();
        assert!(message.contains("límite de espacio"), "{message}");
    }

    #[test]
    fn picks_the_file_the_addon_means() {
        let files = vec![
            (0, "Serie/Temporada 1/episodio-01.mkv".to_string(), 900),
            (1, "Serie/Temporada 1/episodio-02.mkv".to_string(), 800),
            (2, "Serie/poster.jpg".to_string(), 5_000),
            (3, "Serie/muestra.mp4".to_string(), 50),
        ];
        let by_index = Open {
            file_index: Some(1),
            ..Open::new("0".repeat(40))
        };
        assert_eq!(pick_file(&files, &by_index), Some((1, 800)));

        let by_name = Open {
            filename: Some("episodio-02.mkv".into()),
            ..Open::new("0".repeat(40))
        };
        assert_eq!(pick_file(&files, &by_name), Some((1, 800)));

        // Sin pista del Add-on, el video más grande, no el póster.
        assert_eq!(pick_file(&files, &Open::new("0".repeat(40))), Some((0, 900)));

        // Un índice que no existe cae al video más grande, no a un error.
        let lost = Open {
            file_index: Some(99),
            ..Open::new("0".repeat(40))
        };
        assert_eq!(pick_file(&files, &lost), Some((0, 900)));

        let no_video = vec![(0, "leeme.txt".to_string(), 10)];
        assert_eq!(pick_file(&no_video, &Open::new("0".repeat(40))), None);
    }

    #[test]
    fn keeps_only_sane_trackers() {
        let trackers = vec![
            "udp://tracker.example.org:1337/announce".to_string(),
            "udp://tracker.example.org:1337/announce".to_string(),
            "file:///etc/passwd".to_string(),
            "https://tracker.example.org/announce".to_string(),
        ];
        assert_eq!(
            clean_trackers(&trackers, true),
            Some(vec![
                "udp://tracker.example.org:1337/announce".to_string(),
                "https://tracker.example.org/announce".to_string(),
            ])
        );
        assert_eq!(clean_trackers(&trackers, false), None);
    }
}
