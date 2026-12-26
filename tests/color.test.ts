import { describe, expect, it } from 'vitest';

import { lighter, meshOf, withOpacity } from '@/lib/color';

describe('colours', () => {
  it('makes the colours of a page out of one light', () => {
    const mesh = meshOf('#FF8A4C');
    expect(mesh).toMatch(/^[0-9A-F]{96}$/);
    const brightest = (from: number) => Number.parseInt(mesh.slice(from, from + 2), 16);
    // Darker towards the bottom, where the words are.
    expect(brightest(6)).toBeGreaterThan(brightest(78));
    expect(meshOf('#FFFFFF')).toMatch(/^[0-9A-F]{96}$/);
  });

  it('makes a colour thinner', () => {
    expect(withOpacity('#FF8A4C', 0.5)).toBe('rgba(255,138,76,0.5)');
  });

  it('makes a colour lighter', () => {
    expect(lighter('#000000', 0.5)).toBe('#808080');
    expect(lighter('#FF8A4C', 0)).toBe('#ff8a4c');
    expect(lighter('#FF8A4C', 1)).toBe('#ffffff');
  });
});
