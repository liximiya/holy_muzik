const {
  AndroidConfig,
  withAndroidManifest,
  withAndroidStyles,
  withAppBuildGradle,
  withGradleProperties,
} = require('expo/config-plugins');

/**
 * Six additions to the generated Android project:
 *
 * 1. Release signing. Put these into `~/.gradle/gradle.properties` (never into the
 *    repository): holyKeystoreFile, holyKeystorePassword, holyKeyAlias, holyKeyPassword.
 *    Without them a release build is signed with the debug key, so anyone can build.
 * 2. `-PholySplitApk=true` makes a separate, three times smaller APK for each processor
 *    from `reactNativeArchitectures`, except the 32-bit x86 that no phone has.
 * 3. Nothing for the processors that are not in this list. Libraries come with ready parts for
 *    all of them, and where the parts of the app itself are missing it would only crash.
 * 4. Short native build paths: on Windows long ones break the build at 260 characters.
 * 5. No white strip behind the system buttons: the app draws there itself.
 * 6. A place on the home screen of a television. The rest of it is in the manifest of `holy-player`.
 */
const SIGNING = `
        if (findProperty('holyKeystoreFile')) {
            release {
                storeFile file(findProperty('holyKeystoreFile'))
                storePassword findProperty('holyKeystorePassword')
                keyAlias findProperty('holyKeyAlias')
                keyPassword findProperty('holyKeyPassword')
            }
        }`;

const SPLITS = String.raw`
    def processors = ['armeabi-v7a', 'arm64-v8a', 'x86', 'x86_64']
    def abis = (findProperty('reactNativeArchitectures') ?: processors.join(',')).split(',')*.trim()
    splits {
        abi {
            enable findProperty('holySplitApk') == 'true'
            reset()
            include(*(abis - 'x86'))
            universalApk true
        }
    }
    // Not "packaging.excludes": the "pickFirsts" of React Native are stronger.
    tasks.named { it ==~ /merge\w+NativeLibs/ }.configureEach { task ->
        task.doLast {
            (processors - abis).each { new File(task.outputDir.get().asFile, "lib/" + it).deleteDir() }
        }
    }`;

const PROPERTIES = {
  'org.gradle.jvmargs': '-Xmx3g -XX:MaxMetaspaceSize=1g -Dfile.encoding=UTF-8',
  'expo.android.cmakeObjectPathMax': '240',
};

const TELEVISION = 'android.intent.category.LEANBACK_LAUNCHER';

function insertAfter(text, anchor, addition) {
  if (text.includes(addition.trim())) return text;
  if (!text.includes(anchor)) throw new Error(`withAndroid: "${anchor}" not found in build.gradle`);
  return text.replace(anchor, `${anchor}${addition}`);
}

module.exports = function withAndroid(config) {
  config = withAppBuildGradle(config, (app) => {
    let text = app.modResults.contents;
    text = insertAfter(text, 'signingConfigs {', SIGNING);
    text = insertAfter(text, 'android {', SPLITS);
    text = text.replace(
      /(\n {8}release \{[^}]*?)signingConfig signingConfigs\.debug/,
      "$1signingConfig signingConfigs.findByName('release') ?: signingConfigs.debug",
    );
    app.modResults.contents = text;
    return app;
  });
  config = withAndroidStyles(config, (styles) => {
    for (const [name, value, targetApi] of [
      ['android:enforceNavigationBarContrast', 'false', '29'],
      ['android:windowLightNavigationBar', 'false', '27'],
    ]) {
      styles.modResults = AndroidConfig.Styles.assignStylesValue(styles.modResults, {
        add: true,
        parent: AndroidConfig.Styles.getAppThemeGroup(),
        name,
        value,
        targetApi,
      });
    }
    return styles;
  });
  config = withAndroidManifest(config, (manifest) => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(manifest.modResults);
    for (const filter of activity['intent-filter'] ?? []) {
      const names = (filter.category ?? []).map((category) => category.$['android:name']);
      if (names.includes('android.intent.category.LAUNCHER') && !names.includes(TELEVISION)) {
        filter.category.push({ $: { 'android:name': TELEVISION } });
      }
    }
    return manifest;
  });
  return withGradleProperties(config, (gradle) => {
    for (const [key, value] of Object.entries(PROPERTIES)) {
      const known = gradle.modResults.find((item) => item.type === 'property' && item.key === key);
      if (known) known.value = value;
      else gradle.modResults.push({ type: 'property', key, value });
    }
    return gradle;
  });
};
