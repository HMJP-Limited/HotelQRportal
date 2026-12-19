!macro InstallUpdater
  StrCpy $2 "$PROGRAMFILES64\HotelQR Updates"
  ; This file can be running during a silent upgrade. Use a new filename
  ; for each revision so a running helper never blocks a future installer.
  SetOutPath "$2"
  SetOverwrite off
  File "HotelQRResume-v1.exe"
  SetOverwrite on
  SetOutPath "$INSTDIR"
  ReadRegStr $1 HKLM "SYSTEM\CurrentControlSet\Services\HotelQRUpdates" "ImagePath"
  ${If} $1 != ""
    ; Service-driven silent upgrades keep the running verifier in place.
    ; An interactive IT repair can also replace the machine service and pins.
    IfSilent startExisting
    nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "Stop-Service HotelQRUpdates -ErrorAction Stop"'
    Pop $0
    Pop $3
    StrCmp $0 0 +2
    Goto serviceError
    Sleep 1000
  ${EndIf}
  SetOutPath "$2"
  File "HotelQRUpdates.exe"
  SetOutPath "$INSTDIR"
  ${If} $1 == ""
    nsExec::ExecToStack '"$SYSDIR\sc.exe" create HotelQRUpdates binPath= "\"$2\HotelQRUpdates.exe\"" start= delayed-auto DisplayName= "HotelQR Update Service"'
    Pop $0
    Pop $1
    StrCmp $0 0 +2
    Goto serviceError
    nsExec::ExecToLog '"$SYSDIR\sc.exe" failure HotelQRUpdates reset= 86400 actions= restart/60000/restart/120000/restart/300000'
    Pop $0
    SetOutPath "$INSTDIR"
  ${EndIf}
  startExisting:
  nsExec::ExecToStack '"$SYSDIR\sc.exe" start HotelQRUpdates'
  Pop $0
  Pop $1
  StrCmp $0 1056 serviceDone
  StrCmp $0 0 serviceDone
  serviceError:
    MessageBox MB_ICONSTOP "Cannot register or start the HotelQR Update Service. Contact hotel IT." /SD IDOK
    SetErrorLevel 1
    Abort
  serviceDone:
!macroend
!macro RemoveUpdater
  nsExec::ExecToLog '"$SYSDIR\sc.exe" stop HotelQRUpdates'
  Pop $0
  nsExec::ExecToLog '"$SYSDIR\sc.exe" delete HotelQRUpdates'
  Pop $0
  Sleep 1200
  RMDir /r /REBOOTOK "$PROGRAMFILES64\HotelQR Updates"
!macroend
