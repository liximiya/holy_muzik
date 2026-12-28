/** The phone app is described by `app.json` alone. The PC version is the same app built for a browser, see `desktop`. */
module.exports = ({ config }) =>
  process.env.HOLY_DESKTOP
    ? {
        ...config,
        platforms: ['web'],
        web: { bundler: 'metro', output: 'single' },
        // All pages come together: they lie on the disk, and waiting for each of them would be seen as a black window.
        plugins: config.plugins.map((plugin) =>
          plugin[0] === 'expo-router' ? ['expo-router', { ...plugin[1], asyncRoutes: false }] : plugin,
        ),
      }
    : config;
