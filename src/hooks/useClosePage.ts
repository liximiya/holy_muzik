import { useNavigation, useRouter } from 'expo-router';
import { useCallback } from 'react';

/**
 * For a page that closes itself when some work is over. By then the user may have left it, and the
 * page they are looking at has to stay.
 */
export function useClosePage(): () => void {
  const navigation = useNavigation();
  const router = useRouter();
  return useCallback(() => {
    if (navigation.isFocused()) router.back();
  }, [navigation, router]);
}
