const defaultQueue = 'Xprinter XP-80';
function receiptQueue(configured, installed, automatic) {
  const name = configured.trim() || defaultQueue;
  const printer = installed.find((p) => p.name.toLowerCase() === name.toLowerCase())?.name;
  if (!printer) throw Error('Receipt printer unavailable. Check POS terminal settings.');
  const xp80 = printer.toLowerCase() === defaultQueue.toLowerCase();
  const save = /^Microsoft Print to PDF(?: \(redirected \d+\))?$/i.test(printer);
  if (automatic && !xp80) throw Error('Automatic receipts require the Xprinter XP-80 queue.');
  return { printer, xp80, save };
}
function receiptOptions(printer, xp80, pageSize) {
  if (xp80 && pageSize.width > 80100)
    throw Error('Check the receipt roll size in QR Admin before printing.');
  return {
    pageSize,
    printBackground: true,
    margins: { marginType: 'none' },
    silent: true,
    deviceName: printer,
  };
}
// The property clock can differ from the Windows clock, including across midnight.
function reprintStamp(timeZone, at) {
  if (typeof timeZone !== 'string' || !timeZone) throw Error('Hotel time zone is unavailable.');
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(at);
}

module.exports = { receiptQueue, receiptOptions, reprintStamp };
