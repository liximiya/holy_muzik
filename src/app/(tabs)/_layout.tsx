import { Tabs } from 'expo-router';

import { guarded } from '@/components/Boundary';
import { color } from '@/theme';

/** The tab bar itself is the dock: it stays above all screens together with the song. */
export default function TabsLayout() {
  return (
    <Tabs
      tabBar={() => null}
      screenLayout={guarded}
      screenOptions={{
        headerShown: false,
        // Switching tabs is frequent and expected: any animation would only delay it.
        animation: 'none',
        freezeOnBlur: true,
        sceneStyle: { backgroundColor: color.background },
      }}
    >
      {/* The router shows only the tabs named here. */}
      <Tabs.Screen name="index" />
      <Tabs.Screen name="search" />
      <Tabs.Screen name="library" />
    </Tabs>
  );
}
