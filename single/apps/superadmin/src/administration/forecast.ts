export function forecast(samples: { at: number; percent: number }[], free: number, total: number) {
  const first = samples[0],
    last = samples.at(-1);
  const available = free / 2 ** 30;
  const reserve = available - 5;
  if (reserve <= 0) return 'Below the 5 GiB reserve. Suspend builds and expand storage.';
  const span = last && first ? (last.at - first.at) / 86400 : 0;
  const rate =
    span >= 0.25 ? ((last!.percent - first.percent) * total) / (100 * span * 2 ** 30) : 0;
  return [
    available < 6.5 ? "Packaging suspended" : available < 20 ? "Below 20 GiB operating target" : "Packaging reserve available",
    reserve.toFixed(1) + ' GiB above reserve',
    span < 0.25
      ? 'Waiting for six hours of samples'
      : rate > 0
        ? 'Estimated ' +
          (reserve / rate).toFixed(1) +
          ' days to reserve at ' +
          rate.toFixed(2) +
          ' GiB/day over ' +
          Math.round(span * 24) +
          ' hours'
        : 'No net growth in sample window',
    ...(span >= 0.25 ? [7,30,90].map(days => days+"d projection "+Math.min(total/2**30,Math.max(0,available-rate*days)).toFixed(1)+" GiB free") : []),
  ].join(' · ');
}
