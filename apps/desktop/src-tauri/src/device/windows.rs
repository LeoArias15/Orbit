use windows::core::{Interface, GUID};
use windows::Win32::Foundation::HMODULE;
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_HARDWARE;
use windows::Win32::Graphics::Direct3D11::{
    D3D11CreateDevice, ID3D11Device, ID3D11VideoDevice, D3D11_CREATE_DEVICE_VIDEO_SUPPORT,
    D3D11_DECODER_PROFILE_AV1_VLD_PROFILE0, D3D11_DECODER_PROFILE_H264_VLD_NOFGT,
    D3D11_DECODER_PROFILE_HEVC_VLD_MAIN, D3D11_DECODER_PROFILE_HEVC_VLD_MAIN10,
    D3D11_DECODER_PROFILE_VP9_VLD_10BIT_PROFILE2, D3D11_DECODER_PROFILE_VP9_VLD_PROFILE0,
    D3D11_SDK_VERSION, D3D11_VIDEO_DECODER_DESC,
};
use windows::Win32::Graphics::Dxgi::Common::{DXGI_FORMAT, DXGI_FORMAT_NV12, DXGI_FORMAT_P010};

use super::Decoder;

const PROFILES: [(GUID, &str, bool); 6] = [
    (D3D11_DECODER_PROFILE_H264_VLD_NOFGT, "h264", false),
    (D3D11_DECODER_PROFILE_HEVC_VLD_MAIN, "hevc", false),
    (D3D11_DECODER_PROFILE_HEVC_VLD_MAIN10, "hevc", true),
    (D3D11_DECODER_PROFILE_VP9_VLD_PROFILE0, "vp9", false),
    (D3D11_DECODER_PROFILE_VP9_VLD_10BIT_PROFILE2, "vp9", true),
    (D3D11_DECODER_PROFILE_AV1_VLD_PROFILE0, "av1", true),
];
/// De mayor a menor: la tarjeta dice si puede con un tamaño, no hasta cuál llega.
const SIZES: [(u32, u32); 4] = [(7680, 4320), (3840, 2160), (1920, 1088), (1280, 720)];

/// Pregunta a la tarjeta por Direct3D 11, que es lo que usa mpv en Windows.
/// Si no responde, Orbit cuenta solo con el procesador.
pub(super) fn card_decoders() -> Vec<Decoder> {
    match video_device() {
        Ok(device) => {
            let found = decoders(&device);
            log::info!("la tarjeta decodifica {found:?}");
            found
        }
        Err(error) => {
            log::info!("la tarjeta no decodifica video: {error}");
            Vec::new()
        }
    }
}

fn video_device() -> windows::core::Result<ID3D11VideoDevice> {
    let mut device: Option<ID3D11Device> = None;
    // SAFETY: `device` vive durante la llamada.
    unsafe {
        D3D11CreateDevice(
            None,
            D3D_DRIVER_TYPE_HARDWARE,
            HMODULE::default(),
            D3D11_CREATE_DEVICE_VIDEO_SUPPORT,
            None,
            D3D11_SDK_VERSION,
            Some(&mut device),
            None,
            None,
        )?;
    }
    device
        .ok_or_else(windows::core::Error::empty)?
        .cast::<ID3D11VideoDevice>()
}

fn decoders(device: &ID3D11VideoDevice) -> Vec<Decoder> {
    PROFILES
        .iter()
        .filter_map(|(profile, codec, ten_bit)| {
            let format = if *ten_bit {
                DXGI_FORMAT_P010
            } else {
                DXGI_FORMAT_NV12
            };
            let (_, height) = SIZES
                .into_iter()
                .find(|size| accepts(device, profile, format, *size))?;
            Some(Decoder {
                codec,
                ten_bit: *ten_bit,
                // 1080p se decodifica en bloques, hasta la línea 1088.
                max_height: if height == 1088 { 1080 } else { height },
            })
        })
        .collect()
}

fn accepts(
    device: &ID3D11VideoDevice,
    profile: &GUID,
    format: DXGI_FORMAT,
    (width, height): (u32, u32),
) -> bool {
    let description = D3D11_VIDEO_DECODER_DESC {
        Guid: *profile,
        SampleWidth: width,
        SampleHeight: height,
        OutputFormat: format,
    };
    // SAFETY: los datos viven durante las llamadas.
    unsafe {
        device
            .CheckVideoDecoderFormat(profile, format)
            .is_ok_and(|supported| supported.as_bool())
            && device
                .GetVideoDecoderConfigCount(&description)
                .is_ok_and(|count| count > 0)
    }
}
