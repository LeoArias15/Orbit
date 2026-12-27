//! Mensajes de Google Cast (CASTv2): su tamaño en 4 bytes y un protobuf de siete
//! campos, con JSON dentro. Son tan pocos que se leen y escriben a mano.

use std::io;

use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};

/// Límite del protocolo.
const MAX_BYTES: usize = 64 * 1024;
const SENDER: &str = "sender-0";

const VERSION: u64 = 1;
const SOURCE: u64 = 2;
const DESTINATION: u64 = 3;
const NAMESPACE: u64 = 4;
const PAYLOAD_TYPE: u64 = 5;
const PAYLOAD: u64 = 6;

const NUMBER: u64 = 0;
const BYTES: u64 = 2;

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Message {
    /// La otra punta: quién lo mandó o a quién va.
    pub peer: String,
    pub namespace: String,
    pub json: String,
}

pub async fn send(stream: &mut (impl AsyncWrite + Unpin), message: &Message) -> io::Result<()> {
    let mut body = Vec::new();
    put_number(&mut body, VERSION, 0);
    put_text(&mut body, SOURCE, SENDER);
    put_text(&mut body, DESTINATION, &message.peer);
    put_text(&mut body, NAMESPACE, &message.namespace);
    put_number(&mut body, PAYLOAD_TYPE, 0);
    put_text(&mut body, PAYLOAD, &message.json);
    let length = u32::try_from(body.len()).map_err(io::Error::other)?;
    let mut frame = length.to_be_bytes().to_vec();
    frame.append(&mut body);
    stream.write_all(&frame).await?;
    stream.flush().await
}

pub async fn receive(stream: &mut (impl AsyncRead + Unpin)) -> io::Result<Message> {
    let length = stream.read_u32().await? as usize;
    if length > MAX_BYTES {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let mut body = vec![0; length];
    stream.read_exact(&mut body).await?;
    parse(&body).ok_or_else(|| io::ErrorKind::InvalidData.into())
}

fn put_varint(out: &mut Vec<u8>, mut value: u64) {
    while value > 0x7f {
        out.push((value & 0x7f) as u8 | 0x80);
        value >>= 7;
    }
    out.push(value as u8);
}

fn put_number(out: &mut Vec<u8>, field: u64, value: u64) {
    put_varint(out, field << 3 | NUMBER);
    put_varint(out, value);
}

fn put_text(out: &mut Vec<u8>, field: u64, text: &str) {
    put_varint(out, field << 3 | BYTES);
    put_varint(out, text.len() as u64);
    out.extend_from_slice(text.as_bytes());
}

fn take_varint(body: &mut &[u8]) -> Option<u64> {
    let mut value = 0;
    for shift in (0..64).step_by(7) {
        let (&byte, rest) = body.split_first()?;
        *body = rest;
        value |= u64::from(byte & 0x7f) << shift;
        if byte & 0x80 == 0 {
            return Some(value);
        }
    }
    None
}

fn parse(mut body: &[u8]) -> Option<Message> {
    let mut message = Message::default();
    while !body.is_empty() {
        let key = take_varint(&mut body)?;
        match key & 7 {
            NUMBER => {
                take_varint(&mut body)?;
            }
            BYTES => {
                let length = usize::try_from(take_varint(&mut body)?).ok()?;
                let (value, rest) = body.split_at_checked(length)?;
                body = rest;
                let field = match key >> 3 {
                    SOURCE => &mut message.peer,
                    NAMESPACE => &mut message.namespace,
                    PAYLOAD => &mut message.json,
                    _ => continue,
                };
                *field = std::str::from_utf8(value).ok()?.to_owned();
            }
            _ => return None,
        }
    }
    Some(message)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_what_it_reads() {
        tauri::async_runtime::block_on(async {
            let sent = Message {
                peer: "receiver-0".into(),
                namespace: "urn:x-cast:prueba".into(),
                json: format!("{{\"a\":\"{}\"}}", "ñ".repeat(300)),
            };
            let mut wire = Vec::new();
            send(&mut wire, &sent).await.unwrap();
            // Al leer, la otra punta es quien lo mandó.
            let read = receive(&mut wire.as_slice()).await.unwrap();
            assert_eq!(read.peer, SENDER);
            assert_eq!((read.namespace, read.json), (sent.namespace, sent.json));
        });
    }

    #[test]
    fn survives_garbage() {
        for body in [
            &[0x12, 0xff][..],
            &[0x12, 5, b'a'],
            &[0x0f],
            &[0xff; 12],
            &[0x12, 1, 0xff],
        ] {
            assert_eq!(parse(body), None, "{body:?}");
        }
    }
}
