/** 3:05, 1:02:09 */
export function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
}

/** 0,4 */
export function formatDecimal(value: number, language: 'ru' | 'en'): string {
  const digits = String(Math.round(value * 10) / 10);
  return language === 'ru' ? digits.replace('.', ',') : digits;
}

/** 8,3 млн, 62 тыс., 940 */
export function formatCount(value: number, language: 'ru' | 'en'): string {
  const [thousand, million] = language === 'ru' ? ['\u00A0тыс.', '\u00A0млн'] : ['K', 'M'];
  if (value < 1000) return String(Math.round(value));
  const [part, unit] = value < 999_500 ? [value / 1000, thousand] : [value / 1_000_000, million];
  return `${formatDecimal(part >= 100 ? Math.round(part) : part, language)}${unit}`;
}

export function formatBytes(bytes: number, language: 'ru' | 'en'): string {
  const units = language === 'ru' ? ['КБ', 'МБ', 'ГБ'] : ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  // 1 ГБ, 3,3 МБ, 512 МБ
  const digits = formatDecimal(value >= 10 || unit === 0 ? Math.round(value) : value, language);
  return `${digits}\u00A0${units[unit]}`;
}

const MONTHS = {
  ru: [
    'января',
    'февраля',
    'марта',
    'апреля',
    'мая',
    'июня',
    'июля',
    'августа',
    'сентября',
    'октября',
    'ноября',
    'декабря',
  ],
  en: [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ],
};
/** 26 декабря. Written out here because the JavaScript engine has no Russian grammar. */
export function formatDate(date: Date, language: 'ru' | 'en'): string {
  const month = MONTHS[language][date.getMonth()];
  return language === 'ru' ? `${date.getDate()} ${month}` : `${month} ${date.getDate()}`;
}
