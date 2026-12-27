// The API supplies hotel wall times to the minute. Keep them independent of
// the browser's time zone, including on PCs outside the property.
export function hotelMinute(now: string, zone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(now));
  const get = (type: string) => parts.find((part) => part.type === type)!.value;
  return (
    get('year') + '-' + get('month') + '-' + get('day') + 'T' + get('hour') + ':' + get('minute')
  );
}

export function clockLabel(local: string) {
  const hour = Number(local.slice(11, 13));
  return (
    local.slice(11) + ' (' + (hour % 12 || 12) + local.slice(13) + (hour < 12 ? ' AM)' : ' PM)')
  );
}

export function extensionReview(current: string, end: string, now: string) {
  const invalid = !end || end <= current;
  const hour = Number(end.slice(11, 13));
  const pm = end.slice(0, 11) + (hour + 12) + end.slice(13);
  return {
    invalid,
    ended: !invalid && end <= now,
    suggestion: invalid && end && hour < 12 && pm > current ? pm : null,
  };
}
