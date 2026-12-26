import { providerOf } from '@/providers/registry';
import type { SourceId } from '@/providers/types';

import type { Translate } from './index';

export function sourceName(source: SourceId, t: Translate): string {
  if (source === 'local') return t('source.local');
  // The only service whose name is written differently in two languages.
  return source === 'yandex' ? t('source.yandex') : providerOf(source).name;
}
