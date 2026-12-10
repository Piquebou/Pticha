; pticha — usual installation options of Windows software
;
;   Silent installation : /S  /silent  /SILENT  /verysilent
;   All users           : /allusers  (administrator rights)   — current user only: /currentuser
;   Install folder      : /D=C:\Path\pticha  (always last)
;
; Silent uninstall: "Uninstall pticha.exe" /S  (or /silent, /verysilent)

; Installer: recognise /silent and /verysilent (NSIS natively only knows /S)
!macro preInit
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/silent" $R1
  ${IfNot} ${Errors}
    SetSilent silent
  ${EndIf}
  ClearErrors
  ${GetOptions} $R0 "/verysilent" $R1
  ${IfNot} ${Errors}
    SetSilent silent
  ${EndIf}
  ClearErrors
!macroend

; Uninstaller: /S and /silent are already recognised; /verysilent added
!macro customUnInit
  ${IfNot} ${Silent}
    ${GetParameters} $R0
    ClearErrors
    ${GetOptions} $R0 "/verysilent" $R1
    ${IfNot} ${Errors}
      SetSilent silent
      Call un.checkAppRunning
    ${EndIf}
    ClearErrors
  ${EndIf}
!macroend
