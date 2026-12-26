use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Status {
    Idle,
    Loading,
    Ready,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum TrackKind {
    Video,
    Audio,
    Subtitle,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    pub id: i64,
    pub kind: TrackKind,
    pub title: Option<String>,
    pub language: Option<String>,
    pub codec: Option<String>,
    pub external: bool,
    pub selected: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerState {
    pub status: Status,
    /// Segundos desde el inicio.
    pub position: f64,
    /// `None` en los directos y mientras no se conoce.
    pub duration: Option<f64>,
    pub paused: bool,
    pub buffering: bool,
    /// De 0 a 100.
    pub volume: f64,
    pub muted: bool,
    pub tracks: Vec<Track>,
}

impl Default for PlayerState {
    fn default() -> Self {
        Self {
            status: Status::Idle,
            position: 0.0,
            duration: None,
            paused: false,
            buffering: false,
            volume: 100.0,
            muted: false,
            tracks: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum PlayerEvent {
    State { state: PlayerState },
    Ended,
    Failed { message: String },
}

#[derive(Deserialize)]
struct RawTrack {
    id: i64,
    #[serde(rename = "type")]
    kind: String,
    title: Option<String>,
    lang: Option<String>,
    codec: Option<String>,
    #[serde(default)]
    external: bool,
    #[serde(default)]
    selected: bool,
    #[serde(default)]
    albumart: bool,
}

/// Lee la propiedad `track-list` de mpv, que como texto es JSON.
pub(crate) fn parse_tracks(json: &str) -> Vec<Track> {
    let raw: Vec<RawTrack> = serde_json::from_str(json).unwrap_or_default();
    raw.into_iter()
        .filter(|track| !track.albumart)
        .filter_map(|track| {
            let kind = match track.kind.as_str() {
                "video" => TrackKind::Video,
                "audio" => TrackKind::Audio,
                "sub" => TrackKind::Subtitle,
                _ => return None,
            };
            Some(Track {
                id: track.id,
                kind,
                title: track.title,
                language: track.lang,
                codec: track.codec,
                external: track.external,
                selected: track.selected,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_tracks_mpv_reports() {
        let tracks = parse_tracks(
            r#"[
                {"id":1,"type":"video","albumart":false,"selected":true,"codec":"h264"},
                {"id":1,"type":"audio","lang":"spa","selected":true,"codec":"aac"},
                {"id":2,"type":"sub","title":"Forzados","lang":"es","external":true},
                {"id":2,"type":"video","albumart":true},
                {"id":9,"type":"otro"}
            ]"#,
        );
        assert_eq!(tracks.len(), 3);
        assert_eq!(tracks[1].language.as_deref(), Some("spa"));
        assert_eq!(tracks[2].kind, TrackKind::Subtitle);
        assert!(tracks[2].external && !tracks[2].selected);
    }

    #[test]
    fn ignores_an_unreadable_track_list() {
        assert!(parse_tracks("no es json").is_empty());
    }
}
