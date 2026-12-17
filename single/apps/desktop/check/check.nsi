Unicode true
!include "x64.nsh"
Name "HotelQR POS Practice Check"
Icon "hotel.ico"
OutFile "HotelQR-Check.exe"
RequestExecutionLevel user
SetCompressor zlib
ShowInstDetails nevershow
AutoCloseWindow true
Caption "HotelQR POS | Opening the practice check"
Page instfiles
Section
 ${IfNot} ${RunningX64}
   MessageBox MB_ICONSTOP "HotelQR POS requires 64-bit Windows."
   Abort
 ${EndIf}
 InitPluginsDir
 SetOutPath "$PLUGINSDIR\Practice"
 File /r "win\*"
 HideWindow
 ClearErrors
 ExecWait '"$PLUGINSDIR\Practice\HotelQR POS.exe" --practice' $0
 IfErrors failed
 IntCmp $0 0 done
 failed:
 MessageBox MB_ICONSTOP "The practice check could not run. Please report this message and exit code $0."
 done:
 SetOutPath "$TEMP"
SectionEnd
