import { errorKey, useT, type MessageKey } from '@/i18n';

import { Button } from './Button';
import { Empty } from './Empty';
import { Alert, NoWifi } from './icons';

interface Props {
  error: unknown;
  /** What to say if there is no such thing. */
  missing?: MessageKey;
  onRetry: () => void;
}

/** Says what went wrong instead of an empty list, and lets the user try again. */
export function Failure({ error, missing, onRetry }: Props) {
  const t = useT();
  const key = errorKey(error);
  return (
    <Empty
      icon={key === 'error.network' ? NoWifi : Alert}
      title={t(key === 'error.notFound' ? (missing ?? key) : key)}
      action={<Button title={t('common.retry')} onPress={onRetry} />}
    />
  );
}
