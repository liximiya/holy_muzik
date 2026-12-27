import * as SplashScreen from 'expo-splash-screen';
import HolyPlayer from 'holy-player';

/** The first page is drawn. The intro opens the way to it at the right moment; without it the splash just goes. */
export function showApp(): void {
  if (!HolyPlayer.leaveIntro()) SplashScreen.hide();
}
