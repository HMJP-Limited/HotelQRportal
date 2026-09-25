module.exports = {
  ci: {
    collect: {
      url: [process.env.LHCI_MENU_URL],
      numberOfRuns: 3,
      settings: {
        chromeFlags: `--headless --no-sandbox --disable-dev-shm-usage${
          process.env.LHCI_ALLOW_INSECURE_TLS === 'true' ? ' --ignore-certificate-errors' : ''
        }`,
        formFactor: 'mobile',
        throttlingMethod: 'simulate',
        throttling: {
          rttMs: 150,
          throughputKbps: 1638.4,
          requestLatencyMs: 562.5,
          downloadThroughputKbps: 1474.56,
          uploadThroughputKbps: 675,
          cpuSlowdownMultiplier: 4,
        },
        screenEmulation: {
          mobile: true,
          width: 412,
          height: 823,
          deviceScaleFactor: 1.75,
          disabled: false,
        },
      },
    },
    assert: {
      assertions: {
        'categories:performance': ['error', { minScore: 0.8 }],
        'categories:accessibility': ['error', { minScore: 0.95 }],
        interactive: ['error', { maxNumericValue: 2500, aggregationMethod: 'optimistic' }],
        'largest-contentful-paint': [
          'error',
          { maxNumericValue: 2500, aggregationMethod: 'optimistic' },
        ],
        'cumulative-layout-shift': ['error', { maxNumericValue: 0.1 }],
        'resource-summary:document:size': ['error', { maxNumericValue: 80000 }],
        'resource-summary:image:size': ['error', { maxNumericValue: 60000 }],
        'resource-summary:script:size': ['error', { maxNumericValue: 300000 }],
        'total-byte-weight': ['error', { maxNumericValue: 800000 }],
        'uses-responsive-images': 'error',
        'modern-image-formats': 'error',
        'color-contrast': 'error',
      },
    },
    upload: { target: 'filesystem', outputDir: './.lighthouseci' },
  },
};
