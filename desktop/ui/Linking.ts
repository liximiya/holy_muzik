import Original from 'react-native-web/dist/exports/Linking';

/** Links open in the browser of the user; the app has no settings among those of Windows. */
export default Object.assign(Original, { openSettings: async () => undefined });
