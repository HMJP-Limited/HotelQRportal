const fs = require('node:fs'),
  crypto = require('node:crypto'),
  path = require('node:path');
const [installer, dir] = process.argv.slice(2);
const ca = fs.readFileSync(path.join(process.env.HQR_SIGN_DIR, 'HotelQR-CA.cer'));
const leaf = fs.readFileSync(path.join(process.env.HQR_SIGN_DIR, 'HotelQR-Publisher.cer'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const name = path.basename(installer);
if (!/^HotelQR-POS-[0-9.rc-]+-AllUsers-x64\.exe$/.test(name)) throw Error();
const cmd = String.raw`@echo off
setlocal
echo HotelQR POS - IT setup for authorised hotel computers only
echo This installs the hotel code-signing trust certificates for all users.
echo Verify the CA fingerprint with hotel IT before continuing.
echo ${sha(ca)}
echo Close POS in all sessions after synchronising pending work.
pushd "%~dp0" || exit /b 1
choice /C YN /M "Trust this hotel publisher and install POS"
if errorlevel 2 exit /b 1
powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; if(!([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Right-click this file and choose Run as administrator'}; function Test-FileHash($file,$hash){if((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $hash){throw 'File mismatch'}}; Test-FileHash 'HotelQR-CA.cer' '${sha(ca)}'; Test-FileHash 'HotelQR-Publisher.cer' '${sha(leaf)}'; Test-FileHash '${name}' '${sha(fs.readFileSync(installer))}'; if(Get-Process 'HotelQR POS' -ErrorAction SilentlyContinue){throw 'Close POS first'}; Import-Certificate -FilePath 'HotelQR-CA.cer' -CertStoreLocation Cert:\LocalMachine\Root | Out-Null; Import-Certificate -FilePath 'HotelQR-Publisher.cer' -CertStoreLocation Cert:\LocalMachine\TrustedPublisher | Out-Null; $s=Get-AuthenticodeSignature '.\\${name}'; if($s.Status -ne 'Valid' -or !$s.TimeStamperCertificate -or $s.SignerCertificate.Thumbprint -ne '${new crypto.X509Certificate(leaf).fingerprint.replaceAll(':', '')}'){throw 'Invalid installer signature'}; Write-Host $s.Status $s.SignerCertificate.Subject; $p=Start-Process '.\\${name}' -Wait -PassThru; if($p.ExitCode -ne 0){throw 'Installer did not complete'}; Get-Service HotelQRUpdates"
if errorlevel 1 echo Setup incomplete. Check the message above.
popd
pause
`;
fs.writeFileSync(path.join(dir, 'Install-HotelQR.cmd'), cmd.replaceAll('\n', '\r\n'));
fs.writeFileSync(path.join(dir, 'HotelQR-CA.cer'), ca);
fs.writeFileSync(path.join(dir, 'HotelQR-Publisher.cer'), leaf);
