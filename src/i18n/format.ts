export type MessageParams = Record<string, string | number>;

/** Which of the forms "1 трек | 2 трека | 5 треков" fits the number. */
export function pluralForm(language: 'ru' | 'en', count: number): number {
  if (language === 'en') return count === 1 ? 0 : 1;
  const tens = Math.abs(count) % 100;
  const ones = tens % 10;
  if (tens > 10 && tens < 20) return 2;
  if (ones === 1) return 0;
  return ones >= 2 && ones <= 4 ? 1 : 2;
}

/** A television is not called a phone. The two Russian words have the same endings. */
export function forTelevision(text: string): string {
  return text
    .replace(/телефон/g, 'телевизор')
    .replace(/Телефон/g, 'Телевизор')
    .replace(/\bphone\b/gi, 'TV');
}

export function format(language: 'ru' | 'en', message: string, params?: MessageParams): string {
  if (!params) return message;
  let text = message;
  if (typeof params.count === 'number' && message.includes('|')) {
    const forms = message.split('|');
    text = forms[pluralForm(language, params.count)] ?? forms[0] ?? message;
  }
  return text.replace(/\{(\w+)\}/g, (placeholder, name: string) => String(params[name] ?? placeholder));
}
