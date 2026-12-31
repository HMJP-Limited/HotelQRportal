export function forecast(samples: { at: number; percent: number }[], free: number, total: number) {
  const first = samples[0],
    last = samples.at(-1);
  const available = free / 2 ** 30;
  const reserve = available - 40;

  const span = last && first ? (last.at - first.at) / 86400 : 0;
  const rate =
    span >= 0.25 ? ((last!.percent - first.percent) * total) / (100 * span * 2 ** 30) : 0;
  return [
    reserve < 0 ? 'Packaging suspended · below 40 GiB reserve' : 'Packaging reserve available',
    Math.abs(reserve).toFixed(1) + (reserve < 0 ? ' GiB short' : ' GiB above reserve'),
    span < 0.25
      ? 'Waiting for six hours of samples'
      : rate > 0 && reserve >= 0
        ? 'Estimated ' +
          (reserve / rate).toFixed(1) +
          ' days to reserve at ' +
          rate.toFixed(2) +
          ' GiB/day over ' +
          Math.round(span * 24) +
          ' hours'
        : rate > 0
          ? 'Investigate storage growth'
          : 'No net growth in sample window',
    ...(span >= 0.25
      ? [7, 30, 90].map(
          (days) =>
            days +
            'd projection ' +
            Math.min(total / 2 ** 30, Math.max(0, available - rate * days)).toFixed(1) +
            ' GiB free',
        )
      : []),
  ].join(' · ');
}
