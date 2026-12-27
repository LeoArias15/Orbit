//! Pregunta dónde está la entrada de un episodio, para poder saltarla.
//!
//! Los tiempos los marca la gente en IntroDB y SkipDB, que los publican con la
//! licencia ODbL y no piden cuenta. Solo se les dice qué episodio es y cuánto dura.

use reqwest::{Client, Url};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::State;

const INTRODB: &str = "https://api.introdb.app/segments";
const SKIPDB: &str = "https://api.skipdb.tv/api/segments";
/// En lo que dura menos no da tiempo a pulsar el botón.
const SHORTEST: f64 = 8.0;
/// Más que esto es un error de quien la marcó.
const LONGEST: f64 = 300.0;

/// Segundos desde el inicio del video.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Intro {
    start: f64,
    end: f64,
}

#[derive(Deserialize)]
struct Mark {
    start_ms: f64,
    end_ms: f64,
}

/// `None` si nadie la ha marcado o no hay conexión: el video se ve igual.
#[tauri::command]
pub async fn find_intro(
    client: State<'_, Client>,
    imdb: String,
    season: u32,
    episode: u32,
    duration: f64,
) -> Result<Option<Intro>, String> {
    if !is_imdb(&imdb) {
        return Ok(None);
    }
    let mut query = vec![
        ("imdb_id", imdb),
        ("season", season.to_string()),
        ("episode", episode.to_string()),
    ];
    if let Some(intro) = ask(&client, INTRODB, &query)
        .await
        .and_then(|answer| read(answer.get("intro")?, duration))
    {
        return Ok(Some(intro));
    }
    // SkipDB ajusta los tiempos a la duración de esta copia.
    query.push(("duration", format!("{duration:.0}")));
    Ok(ask(&client, SKIPDB, &query)
        .await
        .and_then(|answer| read(answer.get("segments")?.get("intro")?, duration)))
}

async fn ask(client: &Client, api: &str, query: &[(&str, String)]) -> Option<Value> {
    let url = Url::parse_with_params(api, query).ok()?;
    let answer = async {
        client
            .get(url)
            .send()
            .await?
            .error_for_status()?
            .json()
            .await
    };
    answer
        .await
        .map_err(|error: reqwest::Error| log::warn!("entrada del episodio: {error}"))
        .ok()
}

fn read(mark: &Value, duration: f64) -> Option<Intro> {
    let Mark { start_ms, end_ms } = Mark::deserialize(mark).ok()?;
    let intro = Intro {
        start: start_ms / 1000.0,
        end: end_ms / 1000.0,
    };
    let length = intro.end - intro.start;
    (intro.start >= 0.0 && intro.end < duration && (SHORTEST..=LONGEST).contains(&length))
        .then_some(intro)
}

fn is_imdb(id: &str) -> bool {
    id.strip_prefix("tt").is_some_and(|number| {
        !number.is_empty() && number.bytes().all(|byte| byte.is_ascii_digit())
    })
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn reads_only_marks_that_make_sense() {
        let mark = |start: i64, end: i64| json!({ "start_ms": start, "end_ms": end });
        assert_eq!(
            read(&mark(64_400, 107_200), 1320.0),
            Some(Intro {
                start: 64.4,
                end: 107.2
            })
        );
        // Desde el principio, y con decimales.
        let answer = json!({ "start_ms": 0, "end_ms": 104_500.5, "confidence": 1 });
        assert_eq!(
            read(&answer, 3600.0),
            Some(Intro {
                start: 0.0,
                end: 104.5005
            })
        );
        for wrong in [
            mark(0, 0),
            mark(107_200, 64_400),
            mark(1000, 4000),
            mark(0, 900_000),
            mark(1_300_000, 1_340_000),
            json!(null),
            json!({ "start_ms": 5 }),
        ] {
            assert_eq!(read(&wrong, 1320.0), None, "{wrong}");
        }
    }

    #[test]
    fn asks_only_with_imdb_identifiers() {
        assert!(is_imdb("tt0108778"));
        assert!(!is_imdb("tt"));
        assert!(!is_imdb("kitsu:1"));
        assert!(!is_imdb("tt1&season=2"));
    }
}
