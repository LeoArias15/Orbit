//! Las obras que se pueden reproducir.
//!
//! Hay dos puertas de entrada:
//!
//! 1. El catálogo verificado: obras con autor y licencia comprobados.
//! 2. Un torrent que trae un Add-on o que abre el usuario: se reproduce
//!    sin afirmar nada sobre su licencia. La responsabilidad de tener
//!    derecho a verlo es de quien lo abre, igual que al abrir un archivo
//!    local.
//!
//! La ficha sigue siendo la única forma de afirmar una licencia:
//! un torrent del usuario nunca se presenta como obra verificada.

use anyhow::{ensure, Context};
use librqbit::torrent_from_bytes;
use serde::{Deserialize, Serialize};

/// Cada obra son dos archivos en `catalogo/`: su ficha y su `.torrent`.
macro_rules! works {
    ($($name:literal),* $(,)?) => {
        [$((
            $name,
            include_str!(concat!("../catalogo/", $name, ".json")),
            include_bytes!(concat!("../catalogo/", $name, ".torrent")).as_slice(),
        )),*]
    };
}

const WORKS: [(&str, &str, &[u8]); 4] = works![
    "big-buck-bunny",
    "cosmos-laundromat",
    "sintel",
    "tears-of-steel",
];

/// Formatos que mpv reproduce y que los Add-ons suelen traer.
const VIDEO_EXTENSIONS: [&str; 12] = [
    "mp4", "m4v", "mkv", "webm", "mov", "avi", "ts", "m2ts", "mpg", "mpeg", "wmv", "flv",
];

/// Un `.torrent` es metadato, no contenido: si pesa más que esto,
/// no es un torrent normal y no vale la pena parsearlo.
const MAX_TORRENT_BYTES: usize = 16 * 1024 * 1024;

/// Licencias que permiten compartir la obra entera. Una que no esté aquí no
/// entra en el catálogo verificado.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum License {
    #[serde(rename = "CC0 1.0")]
    Cc0,
    #[serde(rename = "CC BY 3.0")]
    CcBy3,
    #[serde(rename = "CC BY 4.0")]
    CcBy4,
    #[serde(rename = "CC BY-SA 3.0")]
    CcBySa3,
    #[serde(rename = "CC BY-SA 4.0")]
    CcBySa4,
}

/// Una obra comprobada. Todos los datos son obligatorios.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Work {
    /// Identifica el contenido exacto: con otro archivo sería otro.
    pub info_hash: String,
    pub name: String,
    /// Quien tiene los derechos.
    pub author: String,
    pub license: License,
    pub license_url: String,
    /// Página del autor donde se comprobó la licencia.
    pub evidence: String,
    pub evidence_note: String,
    /// Quien publica el torrent.
    pub publisher: String,
    pub publisher_url: String,
    pub verified_on: String,
    /// El video, dentro del torrent.
    pub file: String,
    pub bytes: u64,
}

/// Un video dentro de un torrent que abrió el usuario.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TorrentVideo {
    /// Posición dentro del torrent: es lo que va en `only_files`.
    pub index: usize,
    pub file: String,
    pub bytes: u64,
}

/// Lo que trae un `.torrent` del usuario, antes de reproducirlo.
/// Si hay más de un video (una serie, extras), la interfaz deja
/// elegir; si hay uno, se reproduce ese.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UserTorrent {
    pub info_hash: String,
    pub videos: Vec<TorrentVideo>,
}

pub(crate) struct Entry {
    /// `Some` solo si el autor y la licencia están comprobados.
    /// Un torrent del usuario lleva `None` y la interfaz no debe
    /// mostrarle autor ni licencia inventados.
    pub(crate) work: Option<Work>,
    pub(crate) info_hash: String,
    pub(crate) bytes: u64,
    pub(crate) torrent: Vec<u8>,
    /// Posición del video dentro del torrent.
    pub(crate) file_index: usize,
}

pub struct Catalogue {
    entries: Vec<Entry>,
}

impl Catalogue {
    /// El catálogo que viene con Orbit. Una obra que no pase la comprobación
    /// se queda fuera.
    pub fn load() -> Self {
        let entries = WORKS
            .iter()
            .filter_map(|(name, card, torrent)| {
                verify(card, torrent)
                    .inspect_err(|error| log::error!("{name} no entra en el catálogo: {error:#}"))
                    .ok()
            })
            .collect();
        Self { entries }
    }

    /// Solo las obras verificadas: un torrent del usuario no aparece
    /// en el catálogo como si Orbit lo recomendara.
    pub fn works(&self) -> impl Iterator<Item = &Work> {
        self.entries.iter().filter_map(|entry| entry.work.as_ref())
    }

    /// Abre un `.torrent` cualquiera que trajo el usuario y lo deja
    /// listo para reproducir con el flujo de siempre: devuelve su
    /// `info_hash` y a partir de ahí `find` lo encuentra.
    ///
    /// `file_index` es el video elegido de `inspect_user_torrent`;
    /// con `None` se elige el video más grande, que en una película
    /// es la película y no el tráiler ni la muestra.
    pub fn add_user_torrent(
        &mut self,
        torrent: &[u8],
        file_index: Option<usize>,
    ) -> anyhow::Result<String> {
        let inspected = inspect_user_torrent(torrent)?;
        let chosen = match file_index {
            Some(index) => inspected
                .videos
                .iter()
                .find(|video| video.index == index)
                .with_context(|| format!("el torrent no trae un video en la posición {index}"))?,
            None => inspected
                .videos
                .iter()
                .max_by_key(|video| video.bytes)
                .expect("inspect_user_torrent garantiza al menos un video"),
        }
        .clone();

        // Si ese mismo torrent ya estaba verificado, su ficha se
        // conserva: abrirlo a mano no borra lo comprobado.
        let verified = self
            .entries
            .iter()
            .find(|entry| entry.info_hash.eq_ignore_ascii_case(&inspected.info_hash))
            .and_then(|entry| entry.work.clone());
        self.entries
            .retain(|entry| !entry.info_hash.eq_ignore_ascii_case(&inspected.info_hash));

        let info_hash = inspected.info_hash;
        self.entries.push(Entry {
            work: verified,
            info_hash: info_hash.clone(),
            bytes: chosen.bytes,
            torrent: torrent.to_vec(),
            file_index: chosen.index,
        });
        Ok(info_hash)
    }

    /// `None` si ese torrent no está ni verificado ni abierto por
    /// el usuario en esta sesión.
    pub(crate) fn find(&self, info_hash: &str) -> Option<&Entry> {
        self.entries
            .iter()
            .find(|entry| entry.info_hash.eq_ignore_ascii_case(info_hash))
    }

    #[cfg(test)]
    pub(crate) fn with(entry: Entry) -> Self {
        Self {
            entries: vec![entry],
        }
    }
}

/// Lista los videos de un `.torrent` sin comprobar licencia alguna.
/// Solo comprueba que sea un torrent válido y que traiga un video
/// reproducible; lo demás es asunto de quien lo abre.
pub fn inspect_user_torrent(torrent: &[u8]) -> anyhow::Result<UserTorrent> {
    ensure!(
        torrent.len() <= MAX_TORRENT_BYTES,
        "ese archivo es demasiado grande para ser un .torrent"
    );
    let parsed = torrent_from_bytes(torrent).context("torrent dañado")?;
    let info = parsed.info.data.validate()?;
    let videos: Vec<TorrentVideo> = info
        .iter_file_details()
        .enumerate()
        .filter_map(|(index, file)| {
            let name = file.filename.to_string();
            (is_video(&name) && file.len > 0).then_some(TorrentVideo {
                index,
                file: name,
                bytes: file.len,
            })
        })
        .collect();
    ensure!(!videos.is_empty(), "el torrent no trae ningún video");
    Ok(UserTorrent {
        info_hash: parsed.info_hash.as_string(),
        videos,
    })
}

pub(crate) fn is_video(file: &str) -> bool {
    file.rsplit_once('.')
        .map(|(_, extension)| extension.to_lowercase())
        .is_some_and(|extension| VIDEO_EXTENSIONS.contains(&extension.as_str()))
}

/// Comprueba que la ficha y el `.torrent` hablen del mismo contenido.
pub(crate) fn verify(card: &str, torrent: &[u8]) -> anyhow::Result<Entry> {
    let work: Work = serde_json::from_str(card).context("ficha incompleta")?;
    for (field, value) in [
        ("author", &work.author),
        ("publisher", &work.publisher),
        ("evidenceNote", &work.evidence_note),
        ("verifiedOn", &work.verified_on),
    ] {
        ensure!(!value.trim().is_empty(), "falta {field}");
    }
    for url in [&work.license_url, &work.evidence, &work.publisher_url] {
        ensure!(
            url.starts_with("https://"),
            "«{url}» no es una dirección https"
        );
    }
    ensure!(is_video(&work.file), "«{}» no es un video", work.file);

    let parsed = torrent_from_bytes(torrent).context("torrent dañado")?;
    let info_hash = parsed.info_hash.as_string();
    ensure!(
        info_hash == work.info_hash,
        "el torrent es otro: {info_hash}"
    );
    let info = parsed.info.data.validate()?;
    let (file_index, file) = info
        .iter_file_details()
        .enumerate()
        .find(|(_, file)| file.filename.to_string() == work.file)
        .context("el torrent no trae ese video")?;
    ensure!(file.len == work.bytes, "el tamaño no coincide");
    Ok(Entry {
        info_hash: work.info_hash.clone(),
        bytes: work.bytes,
        work: Some(work),
        torrent: torrent.to_vec(),
        file_index,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_work_passes_its_own_check() {
        for (name, card, torrent) in WORKS {
            if let Err(error) = verify(card, torrent) {
                panic!("{name}: {error:#}");
            }
        }
        assert_eq!(Catalogue::load().works().count(), WORKS.len());
    }

    #[test]
    fn rejects_cards_without_proof_or_for_another_torrent() {
        let (_, card, torrent) = WORKS[0];
        let (_, _, other) = WORKS[1];
        assert!(verify(card, other).is_err(), "otro torrent");
        for (from, to) in [
            ("CC BY 3.0", "Todos los derechos reservados"),
            ("\"author\": \"Blender Foundation\"", "\"author\": \" \""),
            ("https://peach.blender.org", "http://peach.blender.org"),
            ("\"evidence\"", "\"otra\""),
            ("276134947", "1"),
            ("Big Buck Bunny.mp4", "poster.jpg"),
        ] {
            assert!(card.contains(from), "{from}");
            assert!(verify(&card.replace(from, to), torrent).is_err(), "{to}");
        }
    }

    #[test]
    fn a_user_torrent_plays_without_pretending_to_be_verified() {
        // Sin catálogo: el mismo .torrent entra solo porque el
        // usuario lo abrió, y no aparece como obra verificada.
        let mut catalogue = Catalogue { entries: vec![] };
        let (_, _, torrent) = WORKS[2];
        let inspected = inspect_user_torrent(torrent).unwrap();
        assert!(!inspected.videos.is_empty());

        let info_hash = catalogue.add_user_torrent(torrent, None).unwrap();
        assert_eq!(info_hash, inspected.info_hash);
        let entry = catalogue.find(&info_hash).expect("recién abierto");
        assert!(entry.work.is_none(), "sin licencia inventada");
        assert!(entry.bytes > 0);
        assert_eq!(catalogue.works().count(), 0);

        // Elegir un video que no existe es un error, no un panic.
        assert!(catalogue.add_user_torrent(torrent, Some(usize::MAX)).is_err());
        // Y la basura no entra ni como torrent del usuario.
        assert!(catalogue.add_user_torrent(b"esto no es un torrent", None).is_err());
    }

    #[test]
    fn only_knows_its_own_hashes() {
        let catalogue = Catalogue::load();
        assert!(catalogue
            .find("08ADA5A7A6183AAE1E09D831DF6748D566095A10")
            .is_some());
        for unknown in [
            "",
            "0000000000000000000000000000000000000000",
            "magnet:?xt=urn:btih:08ada5a7a6183aae1e09d831df6748d566095a10",
            "https://webtorrent.io/torrents/sintel.torrent",
        ] {
            assert!(catalogue.find(unknown).is_none(), "{unknown}");
        }
    }
}
