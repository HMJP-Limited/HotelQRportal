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

; This explicit machine trust step is only for interactive installs. Silent
; upgrades must already have passed the service's publisher check.
!macro ProvisionTrust
 IfSilent trustDone
 MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Install the HotelQR internal software CA and publisher certificates for all users on this hotel-managed PC? Verify the CA SHA-256 with hotel IT first.$\r$\nd2e9fb3aa5099c1fec02c9bf56baca838b744b343091354fc31e2e6fe68b63bf$\r$\nChoose No to cancel setup." IDYES trustApproved
 SetErrorLevel 1
 Abort
 trustApproved:
 SetOutPath "$PROGRAMFILES64\HotelQR Updates"
 File "HotelQR-CA.cer"
 File "HotelQR-Publisher.cer"
 nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "try { $$ErrorActionPreference = $\'Stop$\'; Set-Location -LiteralPath (Join-Path $$env:ProgramW6432 $\'HotelQR Updates$\'); if ((Get-FileHash .\HotelQR-CA.cer).Hash -ne $\'d2e9fb3aa5099c1fec02c9bf56baca838b744b343091354fc31e2e6fe68b63bf$\' -or (Get-FileHash .\HotelQR-Publisher.cer).Hash -ne $\'d06f9866ec0d924aaa81c0204306fe243b214363913ce9e7dd6bd466bc71aa84$\') {exit 2}; Import-Certificate -FilePath .\HotelQR-CA.cer -CertStoreLocation Cert:\LocalMachine\Root; Import-Certificate -FilePath .\HotelQR-Publisher.cer -CertStoreLocation Cert:\LocalMachine\TrustedPublisher; exit 0 } catch {exit 3}"'
 Pop $0
 Pop $3
 StrCmp $0 0 trustDone
 MessageBox MB_ICONSTOP "Windows could not provision HotelQR signing certificates. Contact hotel IT."
 SetErrorLevel 1
 Abort
 trustDone:
!macroend
