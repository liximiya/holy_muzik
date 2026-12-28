import { ru as phone } from '@/i18n/ru';

/** Words that speak of a phone, for a computer. */
export const ru: Record<keyof typeof phone, string> = {
  ...phone,
  'library.phoneAsk': 'Музыка с этого компьютера',
  'library.phoneSettings': 'Открыть настройки',
  'library.phoneEmpty': 'На компьютере нет музыки',
  'library.phoneEmptyHint': 'Перетащите песни в окно или добавьте папку с ними в настройках.',
  'hidden.emptyHint': 'Сюда попадают песни с компьютера, которые вы убрали из приложения.',
  'settings.equalizer': 'Эквалайзер',
  'settings.glassHint': 'Если приложение тормозит, выберите лёгкое',
  'source.local': 'На компьютере',
  'toast.offline': 'Нет интернета, играют песни с компьютера',
};
