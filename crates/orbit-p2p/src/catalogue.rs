//! Las obras que se pueden reproducir. Es la única puerta de entrada.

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

const VIDEO_EXTENSIONS: [&str; 5] = ["mp4", "m4v", "mkv", "webm", "mov"];

/// Licencias que permiten compartir la obra entera. Una que no esté aquí no
/// entra en el catálogo.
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

pub(crate) struct Entry {
    pub(crate) work: Work,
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

    pub fn works(&self) -> impl Iterator<Item = &Work> {
        self.entries.iter().map(|entry| &entry.work)
    }

    /// `None` si nadie comprobó el autor y la licencia de ese torrent.
    pub(crate) fn find(&self, info_hash: &str) -> Option<&Entry> {
        self.entries
            .iter()
            .find(|entry| entry.work.info_hash.eq_ignore_ascii_case(info_hash))
    }

    #[cfg(test)]
    pub(crate) fn with(entry: Entry) -> Self {
        Self {
            entries: vec![entry],
        }
    }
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
    let extension = work.file.rsplit_once('.').map(|(_, it)| it.to_lowercase());
    ensure!(
        extension.is_some_and(|it| VIDEO_EXTENSIONS.contains(&it.as_str())),
        "«{}» no es un video",
        work.file
    );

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
        work,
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
