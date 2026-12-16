export default {
  name: 'HotelQR Staff',
  slug: 'hotelqr-staff',
  version: '1.0.0',
  scheme: 'hotelqr-staff',
  icon: '../../config/hotel/brand-assets/seal-icon.png',
  ios: {
    supportsTablet: true,
    bundleIdentifier: 'com.hotelqr.staff',
    infoPlist: { NSFaceIDUsageDescription: 'Unlock HotelQR Staff on your personal device.' },
  },
  android: {
    allowBackup: false,
    blockedPermissions: [
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
    ],
    package: 'com.hotelqr.staff',
    ...(process.env.GOOGLE_SERVICES_JSON
      ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON }
      : {}),
  },
  extra: process.env.EAS_PROJECT_ID ? { eas: { projectId: process.env.EAS_PROJECT_ID } } : {},
  plugins: [
    './native/with-hotel-printer.cjs',
    'expo-secure-store',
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
