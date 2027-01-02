use std::path::Path;

/// Windows no tiene nada como Landlock que un programa se aplique a sí mismo. Aquí el
/// módulo conserva sus demás límites: proceso aparte, solo el archivo elegido del torrent y nadie
/// entra desde fuera.
#[allow(clippy::unnecessary_wraps)]
pub(crate) fn restrict_files(_folder: &Path) -> anyhow::Result<()> {
    Ok(())
}
