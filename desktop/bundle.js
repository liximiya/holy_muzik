/** Builds the pages of the app for the window: `node bundle.js`, or `node bundle.js --dev` to see errors as they are written. */
const { spawnSync } = require('child_process');
const { cpSync, mkdirSync, readFileSync, writeFileSync } = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const page = path.join(__dirname, 'app');
const isDev = process.argv.includes('--dev');

const cli = path.join(root, 'node_modules', 'expo', 'bin', 'cli');
const { status } = spawnSync(
  process.execPath,
  [cli, 'export', '--platform', 'web', '--output-dir', page, ...(isDev ? ['--dev'] : [])],
  {
    cwd: root,
    stdio: 'inherit',
    // `app.json` speaks of phones only, and Expo would refuse to build anything else.
    env: { ...process.env, HOLY_DESKTOP: '1', EXPO_NO_WEB_SETUP: '1', EXPO_NO_TELEMETRY: '1' },
  },
);
if (status !== 0) process.exit(status ?? 1);

cpSync(path.join(__dirname, 'static'), page, { recursive: true });
const fonts = path.join(page, 'fonts');
mkdirSync(fonts, { recursive: true });
for (const name of ['400Regular', '500Medium', '600SemiBold', '700Bold', '800ExtraBold']) {
  const file = `Onest_${name}.ttf`;
  cpSync(path.join(root, 'node_modules/@expo-google-fonts/onest', name, file), path.join(fonts, file));
}

// The intro is the same as on a phone, with the same film and light.
const raw = path.join(root, 'modules/holy-player/android/src/main/res/raw');
cpSync(raw, path.join(page, 'intro'), { recursive: true, filter: (file) => !file.endsWith('.bin') });

// It begins at once, and is painted in a thread of its own while the app is loading.
require('esbuild').buildSync({
  entryPoints: ['begin', 'worker'].map((name) => path.join(__dirname, 'ui/intro', `${name}.ts`)),
  outdir: path.join(page, 'intro'),
  bundle: true,
  minify: !isDev,
  target: 'chrome140',
});
const index = path.join(page, 'index.html');
writeFileSync(
  index,
  readFileSync(index, 'utf8').replace('<body>', '<body>\n    <script src="/intro/begin.js"></script>'),
);
