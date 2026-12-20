const test = require('node:test');
const assert = require('node:assert/strict');
const script = require('node:fs').readFileSync(__dirname + '/installer.nsi', 'utf8');
test('machine-wide shortcuts open staff sign-in without launching as administrator', () => {
  const exe = '"$INSTDIR\\HotelQR POS.exe"';
  assert.match(script, /RequestExecutionLevel admin/);
  assert.match(script, /SetShellVarContext all/);
  assert.match(script, /SetRegView 64/);
  assert.match(script, /InstallDir "\$PROGRAMFILES64/);
  assert.match(script, /WriteRegStr HKLM/);
  assert.doesNotMatch(script, /HKCU|LOCALAPPDATA|!define MUI_FINISHPAGE_RUN/);
  assert.match(script, /HotelQRDevice\.exe" install/);
  assert.equal(script.match(/!insertmacro AllUsers/g).length, 2);
  assert.doesNotMatch(script, /MUI_FINISHPAGE_RUN_PARAMETERS|--practice/);
  const install = script.split('Section "Uninstall"')[0];
  const shortcuts = install
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('CreateShortcut '));
  assert.equal(shortcuts.length, 3);
  assert(
    shortcuts.includes(
      'CreateShortcut "$SMPROGRAMS\\HotelQR Updater Repair.lnk" "$INSTDIR\\resources\\HotelQRRepair.exe"',
    ),
  );
  assert(
    script
      .split('Section "Uninstall"')[1]
      .includes('Delete "$SMPROGRAMS\\HotelQR Updater Repair.lnk"'),
  );
  for (const dir of ['$DESKTOP', '$SMPROGRAMS']) {
    assert(shortcuts.includes('CreateShortcut "' + dir + '\\HotelQR POS.lnk" ' + exe));
    assert(install.includes('Delete "' + dir + '\\HotelQR POS Practice.lnk"'));
  }
});

test('rejects incompatible editions before changing files or trusting certificates', () => {
  const init = script.split('Function .onInit')[1].split('FunctionEnd')[0];
  assert.match(init, /HQR_LEGACY[\s\S]*IsWin7[\s\S]*AtLeastServicePack[\s\S]*528040/);
  assert.match(init, /AtLeastWin10[\s\S]*SetErrorLevel 1150\s+Abort/);
  const setup = require('node:fs').readFileSync(__dirname + '/updates/bootstrap.cjs', 'utf8');
  assert.match(setup, /CurrentMajorVersionNumber -lt 10.*Is64BitOperatingSystem/);
  assert(setup.indexOf('exit /b 1') < setup.indexOf('function Add-HotelCertificate'));
});
