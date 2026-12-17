# Distribute this pinned client independently using the Windows management system.
# The default only checks the signed manifest and both files.
[CmdletBinding()]
param([string]$Source = $PSScriptRoot, [switch]$Apply, [switch]$Recover)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ($Apply -and $Recover) { throw 'Choose one action.' }
$install = $Apply -or $Recover
if ($install) {
  if ($env:OS -ne 'Windows_NT' -or ![Environment]::Is64BitProcess) { throw 'Use 64-bit Windows.' }
  $principal = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
  if (!$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Managed installation requires administrator rights.' }
}
$cert = [Security.Cryptography.X509Certificates.X509Certificate2]::new([Convert]::FromBase64String('__CERT__'))
$root = if ($install) { $env:ProgramFiles } else { [IO.Path]::GetTempPath() }
$dir = Join-Path $root ('HotelQR-Stage-' + [Guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $dir
function Get-PilotFile([string]$Name,[long]$Limit) {
  $dst = Join-Path $dir $Name
  if ($Source.StartsWith('https://',[StringComparison]::OrdinalIgnoreCase)) {
    $base = [uri]($Source.TrimEnd('/') + '/')
    if ($base.UserInfo -or $base.Query -or $base.Fragment -or !$base.IsDefaultPort) {throw 'Use a plain HTTPS distribution directory.'}
    $req = [Net.HttpWebRequest]::Create([uri]::new($base,$Name))
    $req.AllowAutoRedirect = $false
    $req.Timeout = 60000
    $response = $req.GetResponse()
    try {
      if ([int]$response.StatusCode -ne 200 -or $response.ContentLength -gt $Limit) {throw 'Unexpected response.'}
      $stream = $response.GetResponseStream()
      $out = [IO.File]::OpenWrite($dst)
      try {
        $buf = [byte[]]::new(65536)
        while (($size = $stream.Read($buf,0,$buf.Length)) -gt 0) {
          if ($out.Length + $size -gt $Limit) {throw 'Download too large.'}
          $out.Write($buf,0,$size)
        }
      } finally {$out.Dispose(); $stream.Dispose()}
    } finally {$response.Dispose()}
  } else {
    $src=Join-Path $Source $Name
    if ((Get-Item -LiteralPath $src).Length -gt $Limit) {throw 'File too large.'}
    [IO.File]::Copy($src,$dst)
  }
  return $dst
}
function Test-Package($pkg) {
  if ($pkg.version -cnotmatch '^1\.0\.0-rc\.([0-9]{1,5})$' -or [int]$Matches[1] -ne $pkg.sequence -or $pkg.name -cne "HotelQR-POS-$($pkg.version)-AllUsers-x64.exe" -or $pkg.length -gt 400MB) {throw 'Unexpected package.'}
  $file = Get-PilotFile $pkg.name $pkg.length
  if ((Get-Item -LiteralPath $file).Length -ne $pkg.length -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $pkg.sha256) {throw 'Package hash mismatch.'}
  if ($install) {
    $sig=Get-AuthenticodeSignature -LiteralPath $file
    if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Thumbprint -ne $cert.Thumbprint) {throw 'Publisher trust check failed.'}
  }
}
function Get-InstalledVersion {
  return (Get-ItemProperty -LiteralPath 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\HotelQRPOS').DisplayVersion
}
function Install-PackageFile($pkg) {
  if (Get-Process -Name 'HotelQR POS' -ErrorAction SilentlyContinue) {throw 'POS is open. Retry in a maintenance window.'}
  $proc=Start-Process -FilePath (Join-Path $dir $pkg.name) -WorkingDirectory $dir -ArgumentList '/S' -Wait -PassThru
  if ($proc.ExitCode -ne 0 -or (Get-InstalledVersion) -ne $pkg.version) {throw 'Version installation failed.'}
  $app=Get-AuthenticodeSignature -LiteralPath (Join-Path $env:ProgramFiles 'HotelQR POS\HotelQR POS.exe')
  if ($app.Status -ne 'Valid' -or $app.SignerCertificate.Thumbprint -ne $cert.Thumbprint) {throw 'Installed application verification failed.'}
}
try {
  $bytes=[IO.File]::ReadAllBytes((Get-PilotFile 'pilot.json' 16384))
  $signature=[IO.File]::ReadAllBytes((Get-PilotFile 'pilot.sig' 2048))
  $rsa=[Security.Cryptography.X509Certificates.RSACertificateExtensions]::GetRSAPublicKey($cert)
  if (!$rsa.VerifyData($bytes,$signature,[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.RSASignaturePadding]::Pkcs1)) {throw 'Invalid release signature.'}
  $release = [Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json
  $now=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  if ($release.product -cne 'HotelQR POS' -or $release.platform -cne 'win-x64' -or $release.channel -cne 'pilot' -or $release.issued -gt $now -or $release.expires -le $now -or $release.target.sequence -le $release.recovery.sequence) {throw 'Release expired or incompatible.'}
  if ($install) {
    $current=Get-InstalledVersion
    if ($current -eq $release.target.version -and $Apply) {Write-Output 'Already current.';return}
    if (($Recover -and $current -ne $release.target.version) -or ($Apply -and $current -ne $release.recovery.version)) {throw 'Installed version outside this release pair.'}
  }
  Test-Package $release.recovery
  Test-Package $release.target
  if (!$install) {Write-Output 'Release signature and package hashes matched. No installation requested.';return}
  if ($Recover) {Install-PackageFile $release.recovery;return}
  try {Install-PackageFile $release.target}
  catch {
    if (!(Get-Process -Name 'HotelQR POS' -ErrorAction SilentlyContinue)) {Install-PackageFile $release.recovery}
    throw
  }
} finally {Remove-Item -LiteralPath $dir -Recurse -Force}
