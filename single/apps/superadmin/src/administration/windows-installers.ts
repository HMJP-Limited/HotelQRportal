type Release = { version: string; sha256: string; size: number; expires: number };

export function available(release: Release) {
  return /^[a-f0-9]{64}$/.test(release.sha256) && release.expires * 1000 > Date.now();
}

// Legacy updates remain available in the signed release history for recovery.
export function installerName({ version }: Release) {
  const match = /^(\d+\.\d+\.\d+)(?:-rc\.(\d+(?:\.\d+)?))?(-legacy)?$/.exec(version);
  if (!match) return null;
  const label = match[2] ? 'RC' + match[2] : 'v' + match[1];
  const edition = match[3] ? 'Legacy-Update-Windows7-SP1' : 'Standard-Windows10-11';
  return 'HotelQR-POS-' + label + '-' + edition + '-x64.exe';
}

export function windowsInstallers(releases: Release[]) {
  const valid = releases.filter(available);
  const standard = valid.find((r) => !r.version.endsWith('-legacy'));
  const cards = [];
  if (standard) {
    cards.push({
      ...standard,
      title: 'Standard',
      os: 'Windows 11 or Windows 10 · x64',
      description:
        'Choose Windows 11 for new tills. Use Windows 10 only if it still receives security updates. The PC must trust the hotel publisher.',
    });
  }
  return cards;
}
