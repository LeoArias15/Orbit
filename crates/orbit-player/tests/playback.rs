//! Reproduce un video real, creado con ffmpeg y servido por HTTP local.

use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::process::Command;
use std::sync::mpsc::{channel, Receiver};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use orbit_player::{
    Conversion, Converter, Options, Player, PlayerEvent, PlayerState, Source, Status, Subtitle,
    TrackKind,
};

const SUBTITLES: &str = "1\n00:00:00,000 --> 00:00:05,000\nHola\n";

/// Un MKV de 20 segundos con video, dos audios y un subtítulo.
fn sample() -> Vec<u8> {
    let folder = PathBuf::from(env!("CARGO_TARGET_TMPDIR"));
    let subtitles = folder.join(format!("{:?}.srt", thread::current().id()));
    let video = subtitles.with_extension("mkv");
    fs::write(&subtitles, SUBTITLES).unwrap();
    let status = Command::new("ffmpeg")
        .args(["-y", "-loglevel", "error"])
        .args(["-f", "lavfi", "-i", "testsrc=size=320x180:rate=25"])
        .args([
            "-f", "lavfi", "-i", "sine=440", "-f", "lavfi", "-i", "sine=880", "-i",
        ])
        .arg(&subtitles)
        .args([
            "-map", "0", "-map", "1", "-map", "2", "-map", "3", "-t", "20",
        ])
        .args(["-c:v", "mpeg4", "-c:a", "aac", "-c:s", "srt"])
        .args([
            "-metadata:s:a:0",
            "language=spa",
            "-metadata:s:a:1",
            "language=eng",
        ])
        .arg(&video)
        .status()
        .expect("estas pruebas necesitan ffmpeg");
    assert!(status.success());
    fs::read(video).unwrap()
}

/// Un video de 6 segundos partido en trozos, como lo entregan HLS y DASH.
fn split(list: &str) {
    let folder = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("trozos");
    fs::create_dir_all(&folder).unwrap();
    let status = Command::new("ffmpeg")
        .args(["-y", "-loglevel", "error"])
        .args(["-f", "lavfi", "-i", "testsrc=size=320x180:rate=25"])
        .args(["-f", "lavfi", "-i", "sine=440", "-t", "6"])
        .args(["-c:v", "mpeg4", "-g", "25", "-c:a", "aac"])
        .arg(list)
        .current_dir(folder)
        .status()
        .expect("estas pruebas necesitan ffmpeg");
    assert!(status.success());
}

struct Server {
    base: String,
    requests: Arc<Mutex<Vec<String>>>,
}

impl Server {
    fn start(video: Vec<u8>) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let requests = Arc::new(Mutex::new(Vec::new()));
        let (log, video) = (Arc::clone(&requests), Arc::new(video));
        thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let (log, video) = (Arc::clone(&log), Arc::clone(&video));
                thread::spawn(move || answer(stream, &video, &log));
            }
        });
        Self { base, requests }
    }
}

fn answer(mut stream: TcpStream, video: &[u8], log: &Mutex<Vec<String>>) {
    let request: String = BufReader::new(stream.try_clone().unwrap())
        .lines()
        .map_while(Result::ok)
        .take_while(|line| !line.is_empty())
        .map(|line| line + "\n")
        .collect();
    let start: usize = request
        .lines()
        .find_map(|line| line.strip_prefix("Range: bytes="))
        .and_then(|range| range.split('-').next()?.parse().ok())
        .unwrap_or(0);
    let path = request.split(' ').nth(1).unwrap_or("").to_owned();
    log.lock().unwrap().push(request);
    let _ = match path.as_str() {
        "/video.mkv" => {
            let head = format!(
                "HTTP/1.1 206 Partial Content\r\nAccept-Ranges: bytes\r\nContent-Length: {}\r\nContent-Range: bytes {}-{}/{}\r\nConnection: close\r\n\r\n",
                video.len() - start,
                start,
                video.len() - 1,
                video.len()
            );
            stream
                .write_all(head.as_bytes())
                .and_then(|()| stream.write_all(&video[start..]))
        }
        "/es.srt" => stream.write_all(
            format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{SUBTITLES}",
                SUBTITLES.len()
            )
            .as_bytes(),
        ),
        path if path.starts_with("/trozos/") => {
            let folder = PathBuf::from(env!("CARGO_TARGET_TMPDIR"));
            let body = fs::read(folder.join(&path[1..])).unwrap();
            let head = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            stream
                .write_all(head.as_bytes())
                .and_then(|()| stream.write_all(&body))
        }
        _ => stream
            .write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"),
    };
}

fn player() -> (Player, Receiver<PlayerEvent>) {
    let (sender, events) = channel();
    let sender = Mutex::new(sender);
    let player = Player::headless(move |event| {
        let _ = sender.lock().unwrap().send(event);
    })
    .unwrap();
    (player, events)
}

fn wait_for(
    events: &Receiver<PlayerEvent>,
    what: &str,
    accept: impl Fn(&PlayerEvent) -> bool,
) -> PlayerEvent {
    let deadline = Instant::now() + Duration::from_secs(20);
    loop {
        let left = deadline.saturating_duration_since(Instant::now());
        match events.recv_timeout(left) {
            Ok(event) if accept(&event) => return event,
            Ok(_) => {}
            Err(_) => panic!("no llegó: {what}"),
        }
    }
}

fn wait_state(
    events: &Receiver<PlayerEvent>,
    what: &str,
    accept: impl Fn(&PlayerState) -> bool,
) -> PlayerState {
    let event = wait_for(
        events,
        what,
        |event| matches!(event, PlayerEvent::State { state } if accept(state)),
    );
    match event {
        PlayerEvent::State { state } => state,
        _ => unreachable!(),
    }
}

#[test]
fn plays_pauses_seeks_and_finishes() {
    let server = Server::start(sample());
    let (player, events) = player();
    player
        .load(&Source {
            url: format!("{}/video.mkv", server.base),
            headers: vec![("X-Orbit".into(), "uno, dos".into())],
            ..Source::default()
        })
        .unwrap();

    let state = wait_state(&events, "reproducción", |state| {
        state.status == Status::Ready && state.position > 0.3 && state.duration.is_some()
    });
    assert!((state.duration.unwrap() - 20.0).abs() < 0.5);
    let audio: Vec<_> = state
        .tracks
        .iter()
        .filter(|track| track.kind == TrackKind::Audio)
        .map(|track| track.language.as_deref())
        .collect();
    assert_eq!(audio, [Some("spa"), Some("eng")]);
    assert!(server.requests.lock().unwrap()[0].contains("X-Orbit: uno, dos\n"));

    player.set_paused(true).unwrap();
    wait_state(&events, "pausa", |state| state.paused);
    let before = player.state().position;
    thread::sleep(Duration::from_millis(500));
    assert!((player.state().position - before).abs() < 0.1);

    player.seek(12.0).unwrap();
    wait_state(&events, "salto", |state| {
        (state.position - 12.0).abs() < 0.2
    });

    player.set_volume(35.0).unwrap();
    wait_state(&events, "volumen", |state| {
        (state.volume - 35.0).abs() < 0.1
    });

    player.seek(19.0).unwrap();
    player.set_paused(false).unwrap();
    wait_for(&events, "final", |event| *event == PlayerEvent::Ended);
    assert_eq!(player.state().status, Status::Idle);
}

#[test]
fn changes_audio_and_subtitles() {
    let server = Server::start(sample());
    let (player, events) = player();
    player
        .load(&Source {
            url: format!("{}/video.mkv", server.base),
            ..Source::default()
        })
        .unwrap();
    wait_state(&events, "reproducción", |state| {
        state.status == Status::Ready
    });

    let selected = |state: &PlayerState, kind| {
        state
            .tracks
            .iter()
            .find(|track| track.kind == kind && track.selected)
            .map(|track| track.id)
    };
    player.set_audio_track(2).unwrap();
    wait_state(&events, "segundo audio", |state| {
        selected(state, TrackKind::Audio) == Some(2)
    });
    player.set_subtitle_track(Some(1)).unwrap();
    wait_state(&events, "subtítulo", |state| {
        selected(state, TrackKind::Subtitle) == Some(1)
    });
    player.set_subtitle_track(None).unwrap();
    wait_state(&events, "sin subtítulos", |state| {
        selected(state, TrackKind::Subtitle).is_none()
    });
    player
        .add_subtitle(&format!("{}/es.srt", server.base), "Español", "spa")
        .unwrap();
    wait_state(&events, "subtítulo externo", |state| {
        state.tracks.iter().any(|track| {
            track.external && track.selected && track.title.as_deref() == Some("Español")
        })
    });
    assert!(player
        .add_subtitle(&format!("{}/falta.srt", server.base), "", "")
        .is_err());
    // mpv rechaza lo que se salga de sus límites: aquí se recorta antes.
    for seconds in [-0.5, 0.0, 1e9] {
        player.set_subtitle_delay(seconds).unwrap();
    }
    for scale in [0.0, 1.5, 99.0] {
        player.set_subtitle_scale(scale).unwrap();
    }
    for percent in [84, 100, 900] {
        player.set_subtitle_position(percent).unwrap();
    }
}

#[test]
fn accepts_every_look_offered_in_the_settings() {
    let (player, _events) = player();
    for (hardware, outline, background) in [(true, 0.0, 0.0), (false, 4.5, 0.9)] {
        player
            .configure(&Options {
                hardware,
                subtitle_color: "#FFE45C".into(),
                subtitle_outline: outline,
                subtitle_background: background,
            })
            .unwrap();
    }
}

#[test]
fn starts_where_it_was_left_in_the_preferred_language() {
    let server = Server::start(sample());
    let (player, events) = player();
    let mut source = Source {
        url: format!("{}/video.mkv", server.base),
        start: 12.0,
        languages: vec!["en".into(), "eng".into()],
        ..Source::default()
    };
    player.load(&source).unwrap();
    // La posición no pasa por cero, que borraría el avance guardado.
    let mut positions = Vec::new();
    loop {
        // Antes de cargar llegan los avisos del arranque, con el volumen inicial.
        let state = wait_state(&events, "reproducción", |state| {
            state.status != Status::Idle
        });
        positions.push(state.position);
        if state.status == Status::Ready && state.position > 12.2 {
            break;
        }
    }
    assert!(
        positions.iter().all(|position| *position > 11.5),
        "{positions:?}"
    );
    let audio = |state: &PlayerState| {
        let track = state
            .tracks
            .iter()
            .find(|track| track.kind == TrackKind::Audio && track.selected)?;
        track.language.clone()
    };
    assert_eq!(audio(&player.state()).as_deref(), Some("eng"));

    // Lo del video anterior no se queda para el siguiente.
    source.start = 0.0;
    source.languages = vec!["es".into(), "spa".into()];
    player.load(&source).unwrap();
    let state = wait_state(&events, "segundo video", |state| {
        state.status == Status::Ready && state.position > 0.1
    });
    assert!(state.position < 5.0);
    assert_eq!(audio(&player.state()).as_deref(), Some("spa"));
}

#[test]
fn reports_a_broken_link_and_keeps_working() {
    let server = Server::start(sample());
    let (player, events) = player();
    player
        .load(&Source {
            url: format!("{}/no-existe.mkv", server.base),
            ..Source::default()
        })
        .unwrap();
    wait_for(
        &events,
        "error",
        |event| matches!(event, PlayerEvent::Failed { message } if !message.is_empty()),
    );

    player
        .load(&Source {
            url: format!("{}/video.mkv", server.base),
            ..Source::default()
        })
        .unwrap();
    wait_state(&events, "reproducción", |state| {
        state.status == Status::Ready
    });

    player.stop().unwrap();
    wait_state(&events, "detenido", |state| state.status == Status::Idle);
}

#[test]
fn plays_hls_and_dash() {
    let server = Server::start(Vec::new());
    for list in ["lista.m3u8", "lista.mpd"] {
        split(list);
        let (player, events) = player();
        player
            .load(&Source {
                url: format!("{}/trozos/{list}", server.base),
                ..Source::default()
            })
            .unwrap();
        wait_state(&events, list, |state| {
            state.status == Status::Ready && state.position > 0.5
        });
    }
}

#[test]
fn never_opens_local_files() {
    let (player, _events) = player();
    let source = Source {
        url: "file:///etc/hostname".into(),
        ..Source::default()
    };
    assert!(player.load(&source).is_err());
    assert!(player.add_subtitle("/etc/hostname", "", "").is_err());
}

/// Lo que dice ffprobe de un video: códecs, alto y duración.
fn inspect(video: &[u8], name: &str) -> String {
    let path = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join(name);
    fs::write(&path, video).unwrap();
    let output = Command::new("ffprobe")
        .args(["-v", "error", "-of", "csv=p=0", "-show_entries"])
        .arg("stream=codec_name,height:format=duration")
        .arg(&path)
        .output()
        .expect("estas pruebas necesitan ffprobe");
    String::from_utf8(output.stdout).unwrap()
}

/// Un cuadro de la parte de abajo, donde van los subtítulos.
fn bottom(name: &str) -> Vec<u8> {
    let output = Command::new("ffmpeg")
        .args(["-v", "error", "-ss", "1", "-i"])
        .arg(PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join(name))
        .args(["-vf", "crop=iw:40:0:ih-40", "-frames:v", "1"])
        .args(["-f", "rawvideo", "-pix_fmt", "gray", "-"])
        .output()
        .unwrap();
    output.stdout
}

fn convert(conversion: &Conversion) -> Vec<u8> {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let _converter = Converter::start(conversion, port).unwrap();
    let mut video = Vec::new();
    let (mut stream, _) = listener.accept().unwrap();
    stream.read_to_end(&mut video).unwrap();
    video
}

#[test]
#[cfg(not(windows))] // En Windows aún no se prueba la conversión; ver docs/ESTADO.md.
fn converts_for_a_browser_with_the_subtitles_drawn() {
    let server = Server::start(sample());
    let source = Source {
        url: format!("{}/video.mkv", server.base),
        headers: vec![("X-Orbit".into(), "uno, dos".into())],
        start: 2.0,
        ..Source::default()
    };
    let mut conversion = Conversion {
        source,
        subtitle_scale: 1.0,
        ..Conversion::default()
    };
    let plain = convert(&conversion);
    let found = inspect(&plain, "sin.mp4");
    assert!(found.contains("h264,180"), "{found}");
    assert!(found.contains("aac"), "{found}");
    let duration: f64 = found.lines().last().unwrap().trim().parse().unwrap();
    assert!((duration - 18.0).abs() < 0.5, "{found}");
    assert!(server.requests.lock().unwrap()[0].contains("X-Orbit: uno, dos\n"));

    // La imagen se mueve poco ahí abajo: lo que cambia es el texto.
    let without = bottom("sin.mp4");
    let drawn = |frame: &[u8]| {
        let changed = |(one, other): &(&u8, &u8)| one.abs_diff(**other) > 100;
        frame.iter().zip(&without).filter(changed).count()
    };
    for (subtitle, name) in [
        (Subtitle::Track(1), "suyo.mp4"),
        (
            Subtitle::Url(format!("{}/es.srt", server.base)),
            "aparte.mp4",
        ),
    ] {
        conversion.subtitle = Some(subtitle);
        inspect(&convert(&conversion), name);
        let changed = drawn(&bottom(name));
        assert!((50..1500).contains(&changed), "{name}: {changed}");
    }
}

#[test]
#[cfg(not(windows))]
fn stops_converting_when_nobody_is_watching() {
    let server = Server::start(sample());
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let conversion = Conversion {
        source: Source {
            url: format!("{}/video.mkv", server.base),
            ..Source::default()
        },
        ..Conversion::default()
    };
    let port = listener.local_addr().unwrap().port();
    let converter = Converter::start(&conversion, port).unwrap();
    let (mut stream, _) = listener.accept().unwrap();
    stream.read_exact(&mut [0; 1000]).unwrap();
    let before = Instant::now();
    drop(converter);
    assert!(before.elapsed() < Duration::from_secs(1));
    drop(stream);
}
