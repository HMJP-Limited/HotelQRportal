export default {
  name: 'HotelQR Native',
  slug: 'hotelqr-native',
  ...(process.env.EXPO_OWNER ? { owner: process.env.EXPO_OWNER } : {}),
  version: '1.0.0',
  scheme: 'hotelqr-native',
  icon: '../../config/hotel/brand-assets/seal-icon.png',
  ios: {
    supportsTablet: true,
    bundleIdentifier: 'com.hotelqr.staffnative',
    infoPlist: { NSFaceIDUsageDescription: 'Unlock HotelQR Native on your personal device.' },
  },
  android: {
    allowBackup: false,
    blockedPermissions: [
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
    ],
    package: 'com.hotelqr.staffnative',
    ...(process.env.GOOGLE_SERVICES_JSON
      ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON }
      : {}),
  },
  extra: process.env.EAS_PROJECT_ID ? { eas: { projectId: process.env.EAS_PROJECT_ID } } : {},
  plugins: [
    './native/with-hotel-printer.cjs',
    'expo-secure-store',
    ['expo-sqlite', { useSQLCipher: true }],
    [
      'expo-image-picker',
      { photosPermission: 'Attach a delivery or product photo.', microphonePermission: false },
    ],
    'expo-notifications',
    [
      'expo-camera',
      {
        cameraPermission: 'Scan a hotel table or room card to start an order.',
        recordAudioAndroid: false,
        microphonePermission: false,
      },
    ],
  ],
};
