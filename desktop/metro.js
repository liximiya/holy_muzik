const path = require('path');

const root = path.resolve(__dirname, '..');
const ui = path.join(__dirname, 'ui');

/** Modules that are replaced as a whole, for everybody who asks for them except the replacement itself. */
const MODULES = {
  'holy-player': 'holy-player/index.tsx',
  'expo-haptics': 'haptics.ts',
  'react-native-safe-area-context': 'safeArea.tsx',
};

/** Files of the app, and one of `react-native-web`, that are replaced on a computer. */
const FILES = {
  'src/db/client.ts': 'client.ts',
  'src/store/storage.ts': 'storage.ts',
  'src/hooks/useFadingEdges.ts': 'useFadingEdges.ts',
  'src/hooks/useDock.ts': 'useDock.ts',
  'src/components/dock/RailSong.tsx': 'shell/SongBar.tsx',
  'node_modules/expo-router/build/SafeAreaProvider.js': 'safeArea.tsx',
  'src/components/player/LandscapePlayer.tsx': 'player/Wide.tsx',
  'src/components/player/layout.ts': 'playerLayout.ts',
  'src/components/player/CoverDeck.tsx': 'coverMoves.tsx',
  'src/components/player/PlayerHalo.tsx': 'coverMoves.tsx',
  'src/i18n/ru.ts': 'ru.ts',
  'src/i18n/en.ts': 'en.ts',
  'src/components/ui/icons.tsx': 'icons.tsx',
  'src/lib/computer.ts': 'computer.ts',
  ...Object.fromEntries(
    Object.entries({
      'StyleSheet/preprocess.js': 'preprocess.js',
      'Pressable/index.js': 'Pressable.tsx',
      'ScrollView/index.js': 'ScrollView.tsx',
      'BackHandler/index.js': 'back.ts',
      'AppState/index.js': 'appState.ts',
      'Share/index.js': 'Share.ts',
      'Linking/index.js': 'Linking.ts',
      'findNodeHandle/index.js': 'findNodeHandle.ts',
    }).map(([from, to]) => [`node_modules/react-native-web/dist/exports/${from}`, to]),
  ),
};
const files = new Map(Object.entries(FILES).map(([from, to]) => [path.join(root, from), path.join(ui, to)]));

module.exports = (config) => {
  const inside = (file, folder) => file.startsWith(folder + path.sep);
  // The window of Electron is not a part of the app, and there are thousands of files in it.
  const own = path.join(__dirname, '(node_modules|release|main|app|static)').replace(/[\\/]/g, '[\\\\/]');
  config.resolver.blockList = [].concat(config.resolver.blockList ?? [], new RegExp(`^${own}[\\\\/]`));

  const before = config.resolver.resolveRequest;
  config.resolver.resolveRequest = (context, name, platform) => {
    const from = context.originModulePath;
    const resolve = before ?? context.resolveRequest;
    if (platform !== 'web') return resolve(context, name, platform);
    const isOurs = inside(from, ui);
    if (MODULES[name] && !isOurs) return { type: 'sourceFile', filePath: path.join(ui, MODULES[name]) };
    if (name === 'holy-player') return { type: 'sourceFile', filePath: path.join(ui, MODULES[name]) };
    // What the browser does not have at all. Babel asks for it in the main file of `react-native-web`.
    if (
      /^react-native(-web\/dist\/index)?$/.test(name) &&
      (inside(from, path.join(root, 'src')) || isOurs) &&
      path.basename(from) !== 'react-native.tsx'
    ) {
      return { type: 'sourceFile', filePath: path.join(ui, 'react-native.tsx') };
    }
    const found = resolve(context, name, platform);
    // Expo puts its own empty stand-ins in the place of a few files.
    const file = found.filePath?.replace(/^\0shim:/, path.join(root, 'node_modules') + path.sep);
    const other = files.get(file && path.normalize(file));
    // Replacements lie in `ui` itself and are made of what they replace. Metro remembers answers by folder.
    return other && path.dirname(from) !== ui ? { type: 'sourceFile', filePath: other } : found;
  };
  return config;
};
