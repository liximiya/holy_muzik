/** What `react-native-web` does not have, and the app asks for. The rest is replaced file by file: see `metro.js`. */
export * from 'react-native';

/** Everything the app may ask for is already allowed on a computer. */
export const PermissionsAndroid = {
  PERMISSIONS: {
    READ_MEDIA_AUDIO: 'music',
    READ_EXTERNAL_STORAGE: 'music',
    WRITE_EXTERNAL_STORAGE: 'music',
    POST_NOTIFICATIONS: 'news',
  },
  RESULTS: { GRANTED: 'granted', DENIED: 'denied', NEVER_ASK_AGAIN: 'never_ask_again' },
  check: async () => true,
  request: async () => 'granted',
};

export const TurboModuleRegistry = { get: () => null, getEnforcing: () => null };
