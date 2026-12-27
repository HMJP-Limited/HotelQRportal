import { expect, it } from 'vitest';
import { installerName, windowsInstallers } from './windows-installers.js';

const standard = {
  version: '1.0.0-rc.26',
  sha256: 'a'.repeat(64),
  size: 177787576,
  expires: 4102444800,
};
const legacy = {
  ...standard,
  version: '1.0.0-rc.26-legacy',
  sha256: '997a54b5d18a2c4371c63b00e6962bf67c1c145143447838a1522ee5b9e28901',
  size: 117323200,
};

it('pairs Standard with the separate manual setup without modifying rollout metadata', () => {
  const releases = [Object.freeze(legacy), standard];
  const cards = windowsInstallers(releases);
  expect(cards).toHaveLength(2);
  expect(cards[0]).toMatchObject({ ...standard, title: 'Standard' });
  expect(cards[1]).toMatchObject({
    title: 'Legacy Auto Setup',
    sha256: 'fff5ef6c3e3fd872c5355eb8dfd45f0f1c3fa449e1606775fa042e9b57fe07fe',
    size: 375108104,
  });
});

it('does not advertise a missing, invalid or expired release', () => {
  expect(windowsInstallers([])).toEqual([]);
  expect(
    windowsInstallers([
      { ...legacy, expires: 1 },
      { ...standard, sha256: 'bad' },
    ]),
  ).toEqual([]);
  expect(windowsInstallers([standard])).toHaveLength(1);
});

it('does not reuse the bootstrap for a replaced or newer Legacy build', () => {
  for (const other of [
    { ...legacy, sha256: 'b'.repeat(64) },
    { ...legacy, version: '1.0.0-rc.27-legacy' },
  ]) {
    expect(windowsInstallers([other, legacy])).toMatchObject([{ ...other, title: 'Legacy' }]);
  }
});

it('offers the RC27 bootstrap only for its matching Legacy payload', () => {
  const update = {
    ...legacy,
    version: '1.0.0-rc.27-legacy',
    sha256: 'a98e4681c0b95ca9864f585d873c2736429320ff7dc9d21282c1bfe55ae997f1',
  };
  expect(windowsInstallers([update, legacy])).toMatchObject([
    {
      title: 'Legacy Auto Setup',
      sha256: '0f22ae93bc8badcc83652b2dbf14217f6841d94d942a3ddb0860a9c28886e6d1',
      size: 375109136,
    },
  ]);
});

it('distinguishes browser filenames for Standard, Legacy Auto Setup and Legacy updates', () => {
  const cards = windowsInstallers([standard, legacy]);
  expect(cards.map(installerName)).toEqual([
    'HotelQR-POS-RC26-Standard-Windows10-11-x64.exe',
    'HotelQR-POS-RC26-Legacy-AutoSetup-Windows7-SP1-x64.exe',
  ]);
  expect(installerName(legacy)).toBe('HotelQR-POS-RC26-Legacy-Update-Windows7-SP1-x64.exe');
  expect(installerName({ ...standard, version: '../bad' })).toBeNull();
});

it('pins the RC28 Windows 7 setup separately from the service package', () => {
  const release = {
    ...legacy,
    version: '1.0.0-rc.28-legacy',
    sha256: '162502abb7aedcd1f733b9fc9ce424c2a4841d2fddf4593fb32093ae42da6f05',
  };
  const [setup] = windowsInstallers([release, legacy]);
  expect(setup?.sha256).toBe('87ebf0d5db344b79fafe35ebf2ba72ca5f2f274ec72b278b1ef19a966d1f9dd8');
  expect(installerName(setup!)).toContain('RC28-Legacy-AutoSetup');
  expect(installerName(release)).toContain('RC28-Legacy-Update');
});

it('pins the RC29 Windows 7 setup separately from the service package', () => {
  const release = {
    ...legacy,
    version: '1.0.0-rc.29-legacy',
    sha256: '51a7b70d5d9cb4476da98150156354df79f9f1425539c219e232a34f17643d29',
  };
  const [setup] = windowsInstallers([release, legacy]);
  expect(setup?.sha256).toBe('cdfed58f07771eadcb5d9f2af6013004743d1c076bf8759583ed8de1c8ba85ae');
  expect(installerName(setup!)).toContain('RC29-Legacy-AutoSetup');
  expect(installerName(release)).toContain('RC29-Legacy-Update');
});

it('keeps RC34 Legacy Auto Setup separate from unattended updates', () => {
  const release = {
    ...legacy,
    version: '1.0.0-rc.34-legacy',
    sha256: 'f4129a450fbcf9bc2ebe32317553e51de3ec2e104728889170ae12bdc0da5fc6',
  };
  const [setup] = windowsInstallers([release, legacy]);
  expect(setup?.sha256).toBe('a3b254de7849f65810362b5c83868ae3489f6505c27fc28f51f837481f3efc3e');
  expect(installerName(setup!)).toContain('RC34-Legacy-AutoSetup');
  expect(installerName(release)).toContain('RC34-Legacy-Update');
});

it('keeps RC35 Legacy Auto Setup separate from unattended updates', () => {
  const release = {
    ...legacy,
    version: '1.0.0-rc.35-legacy',
    sha256: '35f9e9da2fbcf48f7a09835dcf3d5a34a037c207fabbbec613cbf1606b88f635',
  };
  const [setup] = windowsInstallers([release, legacy]);
  expect(setup?.sha256).toBe('da3a84a58edcb1850415ff86fb13a81a8284e5d93c71eb8024e53c5d27b2aed7');
  expect(installerName(setup!)).toContain('RC35-Legacy-AutoSetup');
  expect(installerName(release)).toContain('RC35-Legacy-Update');
});

it('offers both RC48.5 downloads and retains the separate unattended package', () => {
  const update = {
    ...legacy,
    version: '1.0.0-rc.48.5-legacy',
    sha256: '82326692ee0115e8c27fc7c3433eeab548f6dc872b6fe59ba507d494fe0ba171',
  };
  const cards = windowsInstallers([{ ...standard, version: '1.0.0-rc.48.5' }, update]);
  expect(cards.map(installerName)).toEqual([
    'HotelQR-POS-RC48.5-Standard-Windows10-11-x64.exe',
    'HotelQR-POS-RC48.5-Legacy-AutoSetup-Windows7-SP1-x64.exe',
  ]);
  expect(installerName(update)).toContain('RC48.5-Legacy-Update');
});

it('recognises current and future RC patch numbers and keeps the Legacy payload separate', () => {
  const current = { ...standard, version: '1.0.0-rc.48.27' };
  const update = {
    ...legacy,
    version: '1.0.0-rc.48.27-legacy',
    sha256: 'fcc1fd16950b38f4e955df106bfaf2a32020b61cf4ee3daf7eaf2074efab16d8',
  };
  const [standardCard, setupCard] = windowsInstallers([current, update]);
  expect(installerName(standardCard!)).toBe('HotelQR-POS-RC48.27-Standard-Windows10-11-x64.exe');
  expect(installerName(setupCard!)).toBe(
    'HotelQR-POS-RC48.27-Legacy-AutoSetup-Windows7-SP1-x64.exe',
  );
  expect(setupCard!.sha256).toBe(
    'b2aeab628e2661ca9d221498370d4df469ecc6909c2cfb1d367d32fb2e686976',
  );
  expect(installerName(update)).toBe('HotelQR-POS-RC48.27-Legacy-Update-Windows7-SP1-x64.exe');
  expect(installerName({ ...update, version: '1.0.0-rc.48.28-legacy' })).toBe(
    'HotelQR-POS-RC48.28-Legacy-Update-Windows7-SP1-x64.exe',
  );
});

it('matches RC48.36 Auto Setup only to its signed Legacy update', () => {
  const current = { ...standard, version: '1.0.0-rc.48.36' };
  const payload = {
    ...legacy,
    version: '1.0.0-rc.48.36-legacy',
    sha256: 'e1291e68173076207cb00f22f2908a536439545f2d22163e3e5aea3a2c3a1bb4',
  };
  const [win, setup] = windowsInstallers([current, payload]);
  expect(installerName(win!)).toBe('HotelQR-POS-RC48.36-Standard-Windows10-11-x64.exe');
  expect(installerName(setup!)).toBe('HotelQR-POS-RC48.36-Legacy-AutoSetup-Windows7-SP1-x64.exe');
  expect(setup).toMatchObject({
    sha256: '7e53a0d8219d6ecf677e419464d7c56beee3550bf85d5487272a81537ed6c343',
    size: 378120208,
  });
  expect(installerName(payload)).toBe('HotelQR-POS-RC48.36-Legacy-Update-Windows7-SP1-x64.exe');
  expect(windowsInstallers([{ ...payload, sha256: 'a'.repeat(64) }])[0]?.sha256).toBe(
    'a'.repeat(64),
  );
});

it('matches RC48.37 Auto Setup only to its signed Legacy update', () => {
  const current = { ...standard, version: '1.0.0-rc.48.37' };
  const payload = {
    ...legacy,
    version: '1.0.0-rc.48.37-legacy',
    sha256: '4c8f080c40e256871149b52172bf2fa0b920e01ef7feaffd3297b668e8b45f09',
  };
  const [win, setup] = windowsInstallers([current, payload]);
  expect(installerName(win!)).toBe('HotelQR-POS-RC48.37-Standard-Windows10-11-x64.exe');
  expect(installerName(setup!)).toBe('HotelQR-POS-RC48.37-Legacy-AutoSetup-Windows7-SP1-x64.exe');
  expect(setup).toMatchObject({
    sha256: 'f17eda360b9c0e22cfde05f098073b84a749aae3eff793704c05a083f1a53d7d',
    size: 378126344,
  });
  expect(installerName(payload)).toBe('HotelQR-POS-RC48.37-Legacy-Update-Windows7-SP1-x64.exe');
  expect(windowsInstallers([{ ...payload, sha256: 'a'.repeat(64) }])[0]?.sha256).toBe(
    'a'.repeat(64),
  );
});

it('matches RC48.55 Auto Setup only to its signed Legacy update', () => {
  const current = { ...standard, version: '1.0.0-rc.48.55' };
  const payload = {
    ...legacy,
    version: '1.0.0-rc.48.55-legacy',
    sha256: '971a1828c33ea7d4b0eeb8e35a1891ea11c977a746f96883e6b7a44a28a696dd',
  };
  const [win, setup] = windowsInstallers([current, payload]);
  expect(installerName(win!)).toBe('HotelQR-POS-RC48.55-Standard-Windows10-11-x64.exe');
  expect(installerName(setup!)).toBe('HotelQR-POS-RC48.55-Legacy-AutoSetup-Windows7-SP1-x64.exe');
  expect(setup).toMatchObject({
    sha256: '931544335544c7109cb2a3f2b4c15a20d56867d88459842b1eaea66db48de124',
    size: 378126864,
  });
  expect(installerName(payload)).toBe('HotelQR-POS-RC48.55-Legacy-Update-Windows7-SP1-x64.exe');
  expect(windowsInstallers([{ ...payload, sha256: 'a'.repeat(64) }])[0]?.sha256).toBe(
    'a'.repeat(64),
  );
});

it('matches RC48.56 Auto Setup only to its signed Legacy update', () => {
  const current = { ...standard, version: '1.0.0-rc.48.56' };
  const payload = {
    ...legacy,
    version: '1.0.0-rc.48.56-legacy',
    sha256: 'aefb244b2a19bace86cd8566e1d9d3595c5fc18dcddfb27378c138d2d2df789b',
  };
  const [win, setup] = windowsInstallers([current, payload]);
  expect(installerName(win!)).toBe('HotelQR-POS-RC48.56-Standard-Windows10-11-x64.exe');
  expect(installerName(setup!)).toBe('HotelQR-POS-RC48.56-Legacy-AutoSetup-Windows7-SP1-x64.exe');
  expect(setup).toMatchObject({
    sha256: 'bd95781e699d945e3e1b9fd90304062f0e65e8074d8bde7fba24c71cae05208e',
    size: 378131976,
  });
  expect(installerName(payload)).toBe('HotelQR-POS-RC48.56-Legacy-Update-Windows7-SP1-x64.exe');
  expect(windowsInstallers([{ ...payload, sha256: 'a'.repeat(64) }])[0]?.sha256).toBe(
    'a'.repeat(64),
  );
});

it('matches RC48.57 Auto Setup only to its signed Legacy update', () => {
  const current = { ...standard, version: '1.0.0-rc.48.57' };
  const payload = {
    ...legacy,
    version: '1.0.0-rc.48.57-legacy',
    sha256: '7778459be144881b8db4246928d14bf39e79fd9dc7d972099a7a5ac1ef8594a6',
  };
  const [win, setup] = windowsInstallers([current, payload]);
  expect(installerName(win!)).toBe('HotelQR-POS-RC48.57-Standard-Windows10-11-x64.exe');
  expect(installerName(setup!)).toBe('HotelQR-POS-RC48.57-Legacy-AutoSetup-Windows7-SP1-x64.exe');
  expect(setup).toMatchObject({
    sha256: '6fd7fb8f6014059b73316a7317d19e59bb7e887ad320abb2dcff831d706e0a35',
    size: 378136080,
  });
  expect(installerName(payload)).toBe('HotelQR-POS-RC48.57-Legacy-Update-Windows7-SP1-x64.exe');
  expect(windowsInstallers([{ ...payload, sha256: 'a'.repeat(64) }])[0]?.sha256).toBe(
    'a'.repeat(64),
  );
});
