import { describe, expect, it } from 'vitest';

import { en } from '@/i18n/en';
import { format, forTelevision, pluralForm } from '@/i18n/format';
import { ru } from '@/i18n/ru';
import { formatBytes, formatCount, formatTime } from '@/lib/format';

describe('messages', () => {
  it('chooses Russian plural forms', () => {
    const forms = [1, 2, 5, 11, 12, 21, 22, 25, 111, 101].map((n) => pluralForm('ru', n));
    expect(forms).toEqual([0, 1, 2, 2, 2, 0, 1, 2, 2, 0]);
  });
  it('fills in parameters', () => {
    expect(format('ru', ru['common.tracks'], { count: 3 })).toBe('3 песни');
    expect(format('en', en['common.tracks'], { count: 1 })).toBe('1 song');
    expect(format('en', 'Hi {name}', {})).toBe('Hi {name}');
  });
  it('has the same placeholders in both languages', () => {
    const names = (text: string) => [...new Set(text.match(/\{\w+\}/g) ?? [])].sort();
    for (const key of Object.keys(ru) as (keyof typeof ru)[]) {
      expect(names(en[key]), key).toEqual(names(ru[key]));
      const isCounted = ru[key].includes('|');
      expect(ru[key].split('|').length, key).toBe(isCounted ? 3 : 1);
      expect(en[key].split('|').length, key).toBe(isCounted ? 2 : 1);
    }
  });
});

describe('numbers', () => {
  it('formats time and sizes', () => {
    expect([0, 65_000, 3_725_000].map(formatTime)).toEqual(['0:00', '1:05', '1:02:05']);
    expect(formatBytes(3_500_000, 'en')).toBe('3.3\u00A0MB');
    expect(formatBytes(3_500_000, 'ru')).toBe('3,3\u00A0МБ');
    expect(formatBytes(512 * 1024 * 1024, 'ru')).toBe('512\u00A0МБ');
    expect(formatBytes(1024 * 1024 * 1024, 'ru')).toBe('1\u00A0ГБ');
  });
  it('shortens large numbers', () => {
    expect([940, 62_400, 999_600, 8_278_951].map((n) => formatCount(n, 'ru'))).toEqual([
      '940',
      '62,4\u00A0тыс.',
      '1\u00A0млн',
      '8,3\u00A0млн',
    ]);
    expect([62_400, 230_527, 8_278_951].map((n) => formatCount(n, 'en'))).toEqual(['62.4K', '231K', '8.3M']);
  });
});

describe('texts on a television', () => {
  it('does not call it a phone, whatever the case of the word', () => {
    expect(forTelevision('Эквалайзер телефона')).toBe('Эквалайзер телевизора');
    expect(forTelevision('На телефоне нет музыки')).toBe('На телевизоре нет музыки');
    expect(forTelevision('Phone equalizer')).toBe('TV equalizer');
    expect(forTelevision('Keep the headphones on')).toBe('Keep the headphones on');
  });

  it('leaves no phone in any text', () => {
    for (const text of [...Object.values(ru), ...Object.values(en)]) {
      expect(forTelevision(text)).not.toMatch(/телефон|\bphone\b/i);
    }
  });
});
