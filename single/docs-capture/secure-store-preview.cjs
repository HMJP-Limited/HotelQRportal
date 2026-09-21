// Documentation web preview ONLY. Native builds continue using expo-secure-store.
// The preview uses volatile process memory, never localStorage or persistent secrets.
const values = new Map();
exports.getItemAsync = async (key) => values.get(key) ?? null;
exports.setItemAsync = async (key, value) => {
  values.set(key, value);
};
exports.deleteItemAsync = async (key) => {
  values.delete(key);
};
exports.WHEN_UNLOCKED_THIS_DEVICE_ONLY = 'documentation-preview-not-a-keychain';
