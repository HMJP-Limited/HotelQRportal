// Entry point only for the standalone Windows check. No real login or payment.
const { app, dialog, screen, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const start = Date.now();
const results = [
  'HotelQR POS | Windows practice check',
  'POS ' + app.getVersion(),
  new Date().toISOString(),
];
let passed = true;
let finished = false;

async function checkOrder() {
  const wait = async (test) => {
    const until = Date.now() + 12000;
    while (!test()) {
      if (Date.now() > until) throw Error('Timed out');
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
  };
  const el = (selector) => document.querySelector(selector);
  const pause = () => new Promise((resolve) => setTimeout(resolve, 350));
  const output = [];
  let step = 'Opening the practice menu';
  try {
    await wait(() => el('.pos-practice') && el('.pos-product img')?.naturalWidth);
    if (!window.hotelPOS?.practice) throw Error('Practice only');
    output.push('PASS  Practice menu and product images');
    output.push('Window  ' + innerWidth + ' x ' + innerHeight);
    step = 'Checking local storage';
    const key = 'hotelqr.check.sample';
    window.hotelPOS.write(key, 'practice');
    if (window.hotelPOS.read(key) !== 'practice') throw Error('Storage');
    window.hotelPOS.write(key, null);
    output.push('PASS  Protected journal write and read');
    step = 'Selecting Table 04 and adding two products';
    const select = el('select[aria-label="Destination"]');
    select.value = 'table/4';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await pause();
    if (select.value !== 'table/4') throw Error('Destination');
    el('[aria-label="Add Jollof Rice"]').click();
    await pause();
    el('[aria-label="Add Fried Rice"]').click();
    await pause();
    el('[aria-label="Increase Jollof Rice"]').click();
    await pause();
    output.push('PASS  Table selection and item controls');
    step = 'Reviewing the order';
    const action = el('.pos-ticket .pos-action');
    const box = action.getBoundingClientRect();
    const fits =
      box.bottom <= innerHeight + 1 &&
      box.top >= 0 &&
      box.right <= innerWidth + 1 &&
      box.left >= 0 &&
      box.width > 0 &&
      box.height > 0 &&
      action.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)) &&
      document.documentElement.scrollWidth <= innerWidth + 1 &&
      document.documentElement.scrollHeight <= innerHeight + 1;
    output.push((fits ? 'PASS' : 'CHECK') + '  Order screen and review button fit');
    action.click();
    await wait(
      () =>
        el('dialog .pos-review')?.textContent.includes('2 × Jollof Rice') &&
        el('dialog .pos-review').textContent.includes('Fried Rice') &&
        el('dialog .pos-review').textContent.includes('Total due'),
    );
    output.push('PASS  Review with quantities and totals');
    await pause();
    step = 'Completing the practice order';
    const place = el('dialog .pos-review .pos-action');
    if (!window.hotelPOS.practice || !place.textContent.includes('Place order'))
      throw Error('Practice only');
    place.click();
    await wait(() => el('dialog')?.textContent.includes('Practice complete'));
    output.push('PASS  Sample order completed');
  } catch {
    output.push('CHECK  ' + step);
  }
  return output;
}
async function finish(win, problem) {
  if (finished) return;
  finished = true;
  if (problem) results.push('CHECK  ' + problem);
  passed = !results.some((line) => line.startsWith('CHECK'));
  results.push(
    '',
    'Result  ' + (passed ? 'Practice checks passed' : 'Review needed'),
    'No live orders or payments. No paper or drawer test. No report was uploaded.',
  );
  const report = results.join('\r\n') + '\r\n';
  const file = path.join(app.getPath('desktop'), 'HotelQR-Check-' + start + '.txt');
  let saved = false;
  try {
    fs.writeFileSync(file, report, { flag: 'wx', mode: 0o600 });
    saved = true;
  } catch {
    /* The same results are available on screen. */
  }
  const answer = await dialog.showMessageBox({
    type: passed ? 'info' : 'warning',
    title: 'HotelQR POS check',
    message: passed ? 'Practice checks passed' : 'Review needed',
    detail:
      results.slice(3).join('\n') +
      (saved
        ? '\n\nSaved on your desktop as ' + path.basename(file)
        : '\n\nCould not save on the desktop. Take a screenshot of these results.'),
    buttons: saved ? ['Show report', 'Close'] : ['Close'],
    cancelId: saved ? 1 : 0,
  });
  if (saved && answer.response === 0) shell.showItemInFolder(file);
  app.quit();
}
async function run(win) {
  const display = screen.getDisplayMatching(win.getBounds());
  results.push(
    'Platform  ' + process.platform + ' ' + os.release() + ' ' + process.arch,
    'Display  ' +
      display.size.width +
      ' x ' +
      display.size.height +
      ' logical pixels at ' +
      Math.round(display.scaleFactor * 100) +
      '%',
  );
  const timeout = setTimeout(() => void finish(win, 'Practice test timed out'), 45000);
  try {
    await new Promise((resolve) => setTimeout(resolve, 900));
    results.push(...(await win.webContents.executeJavaScript('(' + checkOrder.toString() + ')()')));
    try {
      const printers = await win.webContents.getPrintersAsync();
      results.push('Printer queues found  ' + printers.length);
    } catch {
      results.push('Printer count unavailable');
    }
    results.push('Time  ' + Math.round((Date.now() - start) / 100) / 10 + ' s');
  } catch {
    results.push('CHECK  Could not complete the practice test');
  }
  clearTimeout(timeout);
  await finish(win);
}
module.exports = { run, finish };
