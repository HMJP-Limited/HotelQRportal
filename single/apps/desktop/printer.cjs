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
function receiptOptions(printer, xp80, pageSize, a4 = false) {
  if (a4) {
    if (Math.abs(pageSize.width - 210000) > 1000 || Math.abs(pageSize.height - 297000) > 1000)
      throw Error('Expected an A4 report. Refresh and retry.');
    return {pageSize:'A4',printBackground:true,margins:{marginType:'none'},silent:false};
  }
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
function validatePrintDocument(bytes, reference, outlet) {
  if (!(bytes instanceof ArrayBuffer) || Buffer.from(bytes).subarray(0, 5).toString() !== '%PDF-')
    throw Error('Could not prepare a valid PDF for printing. Refresh the document and retry.');
  if (bytes.byteLength > 15000000)
    throw Error('This document is too large to print from POS. Use a shorter report period or print a smaller section.');
  if (typeof reference !== 'string' || reference.length > 120 ||
      typeof outlet !== 'string' || outlet.length > 64)
    throw Error('Print reference invalid. Refresh the document and retry.');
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

// Retain every unconfirmed job until this operator has checked the paper.
function priorJobs(history) {
  let confirmed = 0;
  return history.filter((job) => job.state === 'check output' || ++confirmed <= 49);
}

module.exports = { priorJobs, receiptQueue, receiptOptions, reprintStamp, validatePrintDocument };

module.exports.printPlan = function printPlan(plan,previous){
 const rule=previous?plan?.repeat:plan?.original;
 if(!rule)return {};
 if(rule.copies===0) throw Error('Printing is disabled for this document at this outlet.');
 if(![1,2,3].includes(rule.copies)||![1,2,3].includes(plan.embedded))
  throw Error('Invalid print quantity.');
 const printer=rule.printer;
 if(printer!==null&&(typeof printer!=='string'||!printer.trim()||printer.length>128||/[\\/\p{Cc}]|^fax$|onenote|print to pdf|xps document|portprompt|file:/iu.test(printer)))throw Error('Invalid printer destination.');
 return {printer,copies:rule.copies,embedded:plan.embedded};
};
