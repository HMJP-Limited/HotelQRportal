const fs = require('node:fs'),
  crypto = require('node:crypto'),
  path = require('node:path');
const [installer, dir] = process.argv.slice(2);
const ca = fs.readFileSync(path.join(process.env.HQR_SIGN_DIR, 'HotelQR-CA.cer'));
const leaf = fs.readFileSync(path.join(process.env.HQR_SIGN_DIR, 'HotelQR-Publisher.cer'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const name = path.basename(installer);
if (!/^HotelQR-POS-[0-9.rc-]+(?:-legacy)?-AllUsers-x64\.exe$/.test(name)) throw Error();
const legacy=name.includes('-legacy-');
const requirements=legacy
 ? String.raw`$v=[Environment]::OSVersion.Version; if($v.Major -ne 6 -or $v.Minor -ne 1 -or $v.Build -lt 7601 -or ![Environment]::Is64BitOperatingSystem -or $PSVersionTable.PSVersion -lt [version]'5.1' -or (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full').Release -lt 528040){exit 1}`
 : String.raw`if ((Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion').CurrentMajorVersionNumber -lt 10 -or ![Environment]::Is64BitOperatingSystem) {exit 1}`;
const cmd = String.raw`@echo off
setlocal
echo HotelQR POS - IT setup for authorised hotel computers only
powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; ${requirements}"
if errorlevel 1 (
  echo ${legacy ? 'Legacy requires Windows 7 SP1 x64 with SHA-2 support, .NET Framework 4.8 and Windows PowerShell 5.1.' : 'Standard requires a supported Windows x64 computer. Use Windows 11 x64 for new tills.'}
  pause
  exit /b 1
)
echo This installs the hotel code-signing trust certificates for all users.
echo Verify the CA fingerprint with hotel IT before continuing.
echo ${sha(ca)}
echo Close POS in all sessions after synchronising pending work.
pushd "%~dp0" || exit /b 1
choice /C YN /M "Trust this hotel publisher and install POS"
if errorlevel 2 exit /b 1
powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; if(!([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Right-click this file and choose Run as administrator'}; function Test-FileHash($file,$hash){if((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $hash){throw 'File mismatch'}}; Test-FileHash 'HotelQR-CA.cer' '${sha(ca)}'; Test-FileHash 'HotelQR-Publisher.cer' '${sha(leaf)}'; Test-FileHash '${name}' '${sha(fs.readFileSync(installer))}'; if(Get-Process 'HotelQR POS' -ErrorAction SilentlyContinue){throw 'Close POS first'}; function Add-HotelCertificate($file,$storeName){$store=New-Object System.Security.Cryptography.X509Certificates.X509Store($storeName,'LocalMachine');try{$store.Open('ReadWrite');$store.Add((New-Object System.Security.Cryptography.X509Certificates.X509Certificate2((Resolve-Path $file).Path)))}finally{$store.Close()}}; Add-HotelCertificate 'HotelQR-CA.cer' 'Root'; Add-HotelCertificate 'HotelQR-Publisher.cer' 'TrustedPublisher'; $s=Get-AuthenticodeSignature '.\\${name}'; if($s.Status -ne 'Valid' -or !$s.TimeStamperCertificate -or $s.SignerCertificate.Thumbprint -ne '${new crypto.X509Certificate(leaf).fingerprint.replaceAll(':', '')}'){throw 'Invalid installer signature'}; Write-Host $s.Status $s.SignerCertificate.Subject; $p=Start-Process '.\\${name}' -Wait -PassThru; if($p.ExitCode -ne 0){throw 'Installer did not complete'}; Get-Service HotelQRUpdates"
if errorlevel 1 echo Setup incomplete. Check the message above.
popd
pause
`;
fs.writeFileSync(path.join(dir, 'Install-HotelQR.cmd'), cmd.replaceAll('\n', '\r\n'));
fs.writeFileSync(path.join(dir, 'HotelQR-CA.cer'), ca);
fs.writeFileSync(path.join(dir, 'HotelQR-Publisher.cer'), leaf);
