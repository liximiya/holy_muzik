import { describe, expect, it } from 'vitest';

import { withoutCredits } from '@/services/lyrics/netease';

describe('withoutCredits', () => {
  it('leaves only what is sung', () => {
    const text = [
      '[00:00.00] 作词 : PHARAOH',
      '[00:00.50] 作曲 : PHARAOH',
      '[00:01.00]Produced by：White Punk',
      '{"t":0,"c":[{"tx":"written by"}]}',
      '[00:12.50]Дико, например',
      '',
      '[00:15.00]Она сказала: ночью',
    ].join('\r\n');
    expect(withoutCredits(text)).toBe('[00:12.50]Дико, например\n[00:15.00]Она сказала: ночью');
  });
  it('drops the translation between the lines', () => {
    const text =
      '[00:10.00]Hello from the other side\n[00:10.00]来自另一边的问候\n[00:14.00]I must have called\n[00:18.00]A thousand times';
    expect(withoutCredits(text)).not.toMatch(/[\u3400-\u9fff]/);
    expect(withoutCredits(text).split('\n')).toHaveLength(3);
  });
  it('keeps the words of a Chinese song', () => {
    const text = '[00:00.00]作词 : 方文山\n[00:20.00]素胚勾勒出青花\n[00:24.00]笔锋浓转淡';
    expect(withoutCredits(text)).toBe('[00:20.00]素胚勾勒出青花\n[00:24.00]笔锋浓转淡');
  });
});
