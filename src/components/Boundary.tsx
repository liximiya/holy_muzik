import { useRouter } from 'expo-router';
import { Component, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Failure } from '@/components/ui/Failure';
import { TopBar } from '@/components/ui/TopBar';
import { color } from '@/theme';

interface State {
  error: Error | null;
}

/** A page that has broken takes neither the music nor the other pages with it. */
export class Boundary extends Component<{ children: ReactNode }, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return <Broken error={error} onRetry={() => this.setState({ error: null })} />;
  }
}

/** For the layout of pages in a navigator. */
export function guarded({ children }: { children: ReactNode }) {
  return <Boundary>{children}</Boundary>;
}

function Broken({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const router = useRouter();
  return (
    <View style={styles.page}>
      <Failure error={error} onRetry={onRetry} />
      {router.canGoBack() && <TopBar title="" isScrolled={false} />}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: 'center', backgroundColor: color.background },
});
