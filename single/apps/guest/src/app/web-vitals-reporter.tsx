'use client';

import { useReportWebVitals } from 'next/web-vitals';

export function WebVitalsReporter() {
  useReportWebVitals((metric) => {
    const body = JSON.stringify({
      id: metric.id,
      name: metric.name,
      value: metric.value,
      rating: metric.rating,
      navigationType: metric.navigationType,
      path: window.location.pathname,
    });
    navigator.sendBeacon(
      '/api/v1/telemetry/web-vitals',
      new Blob([body], { type: 'application/json' }),
    );
  });
  return null;
}
