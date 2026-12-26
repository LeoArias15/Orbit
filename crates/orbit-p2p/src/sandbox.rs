use std::path::Path;

use landlock::{
    path_beneath_rules, Access, AccessFs, Ruleset, RulesetAttr, RulesetCreatedAttr, ABI,
};

/// Lo que hace falta leer del sistema: certificados, DNS y zona horaria.
const SYSTEM: [&str; 6] = ["/etc", "/usr", "/run", "/proc", "/sys", "/dev"];

/// Deja al proceso sin acceso a los archivos de la persona: solo puede escribir
/// en su carpeta temporal. Hay que llamarla antes de crear otros hilos.
pub(crate) fn restrict_files(folder: &Path) -> anyhow::Result<()> {
    let abi = ABI::V3;
    // En un sistema sin Landlock no hace nada: el resto de límites sigue igual.
    let status = Ruleset::default()
        .handle_access(AccessFs::from_all(abi))?
        .create()?
        .add_rules(path_beneath_rules(SYSTEM, AccessFs::from_read(abi)))?
        .add_rules(path_beneath_rules([folder], AccessFs::from_all(abi)))?
        .restrict_self()?;
    log::debug!("aislamiento de archivos: {:?}", status.ruleset);
    Ok(())
}
