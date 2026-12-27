/**
 * After an error in one button React Native closes a released app, and the music stops with it.
 * Broken pages are handled by `Boundary`, and everything else can go on.
 */
export function stayAlive(): void {
  if (__DEV__) return;
  // eslint-disable-next-line no-console -- it is the only trace left of the error
  ErrorUtils.setGlobalHandler((error: unknown) => console.warn('Something has gone wrong', error));
}
