export default {
  name: 'HotelQR Native',
  slug: 'hotelqr-native',
  version: '1.0.2',
  scheme: 'hotelqr-native',
  icon: '../../config/hotel/brand-assets/seal-icon.png',
  ios: {
    supportsTablet: true,
    bundleIdentifier: 'com.hotelqr.staffnative',
    infoPlist: { NSFaceIDUsageDescription: 'Unlock HotelQR Native on your personal device.' },
  },
  android: {
    versionCode: 3,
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
  plugins: [
    './native/with-hotel-printer.cjs',
    'expo-secure-store',
    ['expo-sqlite', { useSQLCipher: true }],
    [
      'expo-image-picker',
      { photosPermission: 'Attach a delivery or product photo.', microphonePermission: false },
    ],
    './native/with-firebase.cjs',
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
