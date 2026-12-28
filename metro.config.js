const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

config.resolver.sourceExts.push('sql');

// Load modules on first use: less work at startup, which slow phones feel the most.
config.transformer.getTransformOptions = async () => ({
  transform: { experimentalImportSupport: true, inlineRequires: true },
});

// The PC version has parts of its own in place of what belongs to Android.
module.exports = process.env.HOLY_DESKTOP ? require('./desktop/metro')(config) : config;
