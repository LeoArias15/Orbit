//! El módulo corre en un proceso aparte: si falla no tira la aplicación, y al
//! cerrarlo se corta toda conexión en el acto.
//!
//! La aplicación le manda una línea con lo que se quiere ver y recibe otra con
//! la dirección del video o el motivo de que no se pueda. El proceso vive
//! mientras siga abierta su entrada, así que también termina si Orbit se cae.

use std::fs;
use std::io::{self, BufRead, ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::thread;

use anyhow::Context;
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, Command};
use tokio::sync::oneshot;

use crate::catalogue::Catalogue;
use crate::engine::{Engine, Network};
use crate::sandbox;

/// Con este argumento, el ejecutable de Orbit es el módulo y no la aplicación.
pub const PROCESS_ARG: &str = "--modulo-p2p";

const FAILED: &str = "El módulo P2P se cerró de forma inesperada.";

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Limits {
    pub upload_bytes_per_second: u32,
    /// Lo que puede ocupar una película mientras se ve.
    pub disk_bytes: u64,
}

/// Un torrent que se quiere ver, tal como lo trae un Add-on.
///
/// Solo el hash es obligatorio. Si el Add-on dice qué archivo es
/// (`file_index`, o su nombre en `filename`), se reproduce ese; si no,
/// el video más grande del torrent. Los `trackers` son los que el
/// Add-on anuncia para encontrar a quien lo comparte, además de la DHT.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Open {
    pub info_hash: String,
    #[serde(default)]
    pub file_index: Option<usize>,
    #[serde(default)]
    pub filename: Option<String>,
    #[serde(default)]
    pub trackers: Vec<String>,
}

impl Open {
    pub fn new(info_hash: impl AsRef<str>) -> Self {
        Self {
            info_hash: info_hash.as_ref().to_owned(),
            file_index: None,
            filename: None,
            trackers: Vec::new(),
        }
    }
}

#[derive(Serialize, Deserialize)]
struct Request {
    #[serde(flatten)]
    open: Open,
    folder: PathBuf,
    limits: Limits,
}

type Answer = Result<String, String>;

/// Una película que se está viendo por P2P.
pub struct Playback {
    child: Child,
    folder: PathBuf,
    pub url: String,
}

impl Playback {
    /// `program` es el ejecutable que responde a [`PROCESS_ARG`]. Si se deja de
    /// esperar la respuesta, el proceso se cierra.
    pub async fn start(
        program: &Path,
        open: &Open,
        folder: &Path,
        limits: Limits,
    ) -> Result<Self, String> {
        let mut child = Command::new(program)
            .arg(PROCESS_ARG)
            // Pueden señalar archivos que el aislamiento no deja leer.
            .env_remove("SSL_CERT_FILE")
            .env_remove("SSL_CERT_DIR")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .map_err(|error| error.to_string())?;
        let folder = folder.to_owned();
        fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
        let request = Request {
            open: open.clone(),
            folder: folder.clone(),
            limits,
        };
        let answer = ask(&mut child, &request).await.unwrap_or_else(|error| {
            log::error!("{error:#}");
            Err(FAILED.to_owned())
        });
        match answer {
            Ok(url) => Ok(Self { child, folder, url }),
            Err(message) => {
                stop(&mut child, &folder).await;
                Err(message)
            }
        }
    }

    /// Corta las conexiones y borra lo descargado.
    pub async fn stop(mut self) {
        stop(&mut self.child, &self.folder).await;
    }
}

async fn ask(child: &mut Child, request: &Request) -> anyhow::Result<Answer> {
    let mut line = serde_json::to_string(request)?;
    line.push('\n');
    // Se deja abierta en `child`: cerrarla termina el proceso.
    let input = child.stdin.as_mut().context("sin entrada")?;
    input.write_all(line.as_bytes()).await?;
    let output = child.stdout.take().context("sin salida")?;
    let mut answer = String::new();
    BufReader::new(output).read_line(&mut answer).await?;
    Ok(serde_json::from_str(&answer)?)
}

async fn stop(child: &mut Child, folder: &Path) {
    if let Err(error) = child.kill().await {
        log::error!("no se pudo cerrar el módulo P2P: {error}");
    }
    clean(folder);
}

/// Borra lo descargado, también lo que dejara un apagón.
pub fn clean(folder: &Path) {
    match fs::remove_dir_all(folder) {
        Err(error) if error.kind() != ErrorKind::NotFound => {
            log::error!("no se pudo borrar {}: {error}", folder.display());
        }
        _ => {}
    }
}

/// El otro lado de [`Playback`]: atiende una película y termina.
pub fn run_process() -> anyhow::Result<()> {
    let mut line = String::new();
    io::stdin().lock().read_line(&mut line)?;
    let request: Request = serde_json::from_str(&line)?;
    // Antes de crear los hilos de tokio, para que valga para todos.
    sandbox::restrict_files(&request.folder)?;
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()?;
    // Vigila la entrada desde ya: Orbit puede cerrarse mientras se busca a alguien.
    let (closing, closed) = oneshot::channel();
    thread::spawn(move || {
        let _ = io::stdin().lock().read_to_end(&mut Vec::new());
        let _ = closing.send(());
    });
    runtime.block_on(async {
        tokio::select! {
            result = attend(&request) => result,
            _ = closed => Ok(()),
        }
    })?;
    runtime.shutdown_background();
    // La carpeta en sí la borra la aplicación: aquí solo se puede vaciar.
    for entry in fs::read_dir(&request.folder)?.flatten() {
        clean(&entry.path());
    }
    Ok(())
}

/// Responde y, si hay película, la mantiene abierta.
async fn attend(request: &Request) -> anyhow::Result<()> {
    let started = Engine::start(
        &Catalogue::load(),
        &request.open,
        &request.folder,
        request.limits,
        Network::Public,
    )
    .await;
    let answer: Answer = match &started {
        Ok(engine) => Ok(engine.url.clone()),
        Err(error) => {
            log::warn!("{error:#}");
            Err(error.to_string())
        }
    };
    let mut output = io::stdout();
    writeln!(output, "{}", serde_json::to_string(&answer)?)?;
    output.flush()?;
    if started.is_ok() {
        std::future::pending::<()>().await;
    }
    Ok(())
}
