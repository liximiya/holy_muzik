import type { Mix } from '@/db/taste';

import type { Translate } from './index';

export function mixName(id: string, t: Translate): string {
  const [kind, number = ''] = id.split('.');
  switch (kind) {
    case 'week':
      return t('mix.week');
    case 'news':
      return t('mix.news');
    case 'forgotten':
      return t('mix.forgotten');
    case 'repeat':
      return t('mix.repeat');
    default:
      return t('mix.day', { number });
  }
}

/** Whom to expect in it. */
export function mixNames({ names }: Pick<Mix, 'names'>, t: Translate): string {
  return t('mix.others', { names: names.slice(0, 3).join(', ') });
}

/** What it is, for the lists whose name does not say it all. */
export function mixNote(mix: Mix, t: Translate): string {
  switch (mix.id.split('.')[0]) {
    case 'week':
      return t('mix.weekNote');
    case 'news':
      return t('mix.newsNote');
    case 'forgotten':
      return t('mix.forgottenNote');
    case 'repeat':
      return t('mix.repeatNote');
    default:
      return mixNames(mix, t);
  }
}
