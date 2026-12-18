Unicode true
!ifdef HQR_SIGN
!uninstfinalize 'bash sign.sh "%1"' = 0
!endif
!include "MUI2.nsh"
!include "x64.nsh"
!ifdef HQR_SIGN
!include "install.nsh"
!endif
Name "HotelQR POS ${HQR_VERSION}"
OutFile "HotelQR-POS-${HQR_VERSION}-AllUsers-x64.exe"
InstallDir "$PROGRAMFILES64\HotelQR POS"
RequestExecutionLevel admin
SetCompressor zlib
!define MUI_ICON "hotel.ico"
!define MUI_UNICON "hotel.ico"
!define MUI_WELCOMEPAGE_TITLE "Install HotelQR POS for all users"
!define MUI_WELCOMEPAGE_TEXT "All Windows users can open this POS. Each person signs in with an individual staff account. Approve this computer once per property in QR Admin.$\r$\n$\r$\nReconcile pending transactions, close POS in every session and remove old per-user versions before installing."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
; Never launch the cashier app with the installer's elevated token.
!define MUI_FINISHPAGE_TEXT "Open HotelQR POS from Start or the desktop as a normal Windows user. Sign in, then match the device code under QR Admin > POS Terminals. After approval, sign in again."
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
; Fail before changing any files if either shortcut is still running.
!macro RequireClosed
 IfFileExists "$INSTDIR\HotelQR POS.exe" 0 done
 System::Call 'kernel32::CreateFileW(w "$INSTDIR\HotelQR POS.exe", i 0x40000000, i 0, p 0, i 3, i 0x80, p 0) p.r0'
 ${If} $0 == -1
   MessageBox MB_ICONSTOP "Close HotelQR POS and Practice before changing this installation. Check your pending work first." /SD IDOK
   SetErrorLevel 1
   Abort
 ${EndIf}
 System::Call 'kernel32::CloseHandle(p r0)'
 done:
!macroend
!macro AllUsers
 SetRegView 64
 SetShellVarContext all
 StrCpy $INSTDIR "$PROGRAMFILES64\HotelQR POS"
!macroend
Function un.onInit
 !insertmacro AllUsers
 !insertmacro RequireClosed
FunctionEnd
Function .onInit
 !insertmacro AllUsers
 !insertmacro RequireClosed
 ${IfNot} ${RunningX64}
  MessageBox MB_ICONSTOP "HotelQR POS requires 64-bit Windows."
  Abort
 ${EndIf}
FunctionEnd
Section
 SetOutPath "$INSTDIR"
 File /r "win\*"
 ClearErrors
 ExecWait '"$INSTDIR\resources\HotelQRDevice.exe" install' $0
 IfErrors failed
 StrCmp $0 0 registered
 failed:
 MessageBox MB_ICONSTOP "Unable to initialize the protected computer registration. Contact hotel IT. The app cannot sign in." /SD IDOK
 SetErrorLevel 1
 Abort
 registered:
 ReadRegStr $0 HKLM "Software\Classes\hotelqr-native\shell\open\command" ""
 ${If} $0 == ""
   WriteRegStr HKLM "Software\Classes\hotelqr-native" "" "URL:HotelQR Staff sign-in"
   WriteRegStr HKLM "Software\Classes\hotelqr-native" "URL Protocol" ""
   WriteRegStr HKLM "Software\Classes\hotelqr-native\shell\open\command" "" '"$INSTDIR\HotelQR POS.exe" -- "%1"'
 ${EndIf}
 WriteUninstaller "$INSTDIR\Uninstall.exe"
 ; Common shortcuts point to the normal sign-in path.
 CreateShortcut "$DESKTOP\HotelQR POS.lnk" "$INSTDIR\HotelQR POS.exe"
 Delete "$DESKTOP\HotelQR POS Practice.lnk"
 CreateShortcut "$SMPROGRAMS\HotelQR POS.lnk" "$INSTDIR\HotelQR POS.exe"
 Delete "$SMPROGRAMS\HotelQR POS Practice.lnk"
 WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\HotelQRPOS" "DisplayName" "HotelQR POS"
 WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\HotelQRPOS" "DisplayVersion" "${HQR_VERSION}"
 WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\HotelQRPOS" "UninstallString" '"$INSTDIR\Uninstall.exe"'
!ifdef HQR_SIGN
 !insertmacro InstallUpdater
!endif
SectionEnd
Section "Uninstall"
!ifdef HQR_SIGN
 !insertmacro RemoveUpdater
!endif
 ReadRegStr $0 HKLM "Software\Classes\hotelqr-native\shell\open\command" ""
 ${If} $0 == '"$INSTDIR\HotelQR POS.exe" -- "%1"'
   DeleteRegKey HKLM "Software\Classes\hotelqr-native"
 ${EndIf}
 Delete "$DESKTOP\HotelQR POS.lnk"
 Delete "$DESKTOP\HotelQR POS Practice.lnk"
 Delete "$SMPROGRAMS\HotelQR POS.lnk"
 Delete "$SMPROGRAMS\HotelQR POS Practice.lnk"
 DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\HotelQRPOS"
 DeleteRegKey HKLM "SOFTWARE\HotelQR\SharedPOS"
 !include "files.nsh"
 Delete "$INSTDIR\Uninstall.exe"
 RMDir "$INSTDIR\resources"
 RMDir "$INSTDIR\locales"
 RMDir "$INSTDIR"
SectionEnd
