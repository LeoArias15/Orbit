; La tarea de los avisos la crea Orbit al abrirse: ver src/notices/windows.rs.
!macro NSIS_HOOK_PREUNINSTALL
  ${If} $UpdateMode <> 1
    nsExec::Exec 'schtasks /Delete /F /TN "Orbit avisos"'
    Pop $0
  ${EndIf}
!macroend
