/** Before anything else: the fonts of the app, and what React Native has in the place of a browser. */
const styles = document.createElement('link');
styles.rel = 'stylesheet';
styles.href = '/holy.css';
document.head.append(styles);

// An error in one button does not stop the music here, so nobody needs to handle it.
(globalThis as unknown as { ErrorUtils: object }).ErrorUtils ??= { setGlobalHandler: () => undefined };

export {};
