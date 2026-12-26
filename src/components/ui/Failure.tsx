import { errorKey, useT } from '@/i18n';

import { Button } from './Button';
import { Empty } from './Empty';
import { Alert } from './icons';

interface Props {
  error: unknown;
  onRetry: () => void;
}

/** Says what went wrong instead of an empty list, and lets the user try again. */
export function Failure({ error, onRetry }: Props) {
  const t = useT();
  return (
    <Empty
      icon={Alert}
      title={t(errorKey(error))}
      action={<Button title={t('common.retry')} onPress={onRetry} />}
    />
  );
}
