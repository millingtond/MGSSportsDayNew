import { describe, expect, it } from 'vitest';
import { contrastRatio, contrastText, chipStyle, formColour, FORM_PALETTE, YEAR_COLOURS, INK } from '../src/index';

describe('brand colours', () => {
  it('every form-palette colour gets AA text', () => {
    for (const c of FORM_PALETTE) expect(contrastRatio(c, contrastText(c)), c).toBeGreaterThanOrEqual(4.5);
  });

  it('every year colour gets AA text', () => {
    for (const c of Object.values(YEAR_COLOURS)) expect(contrastRatio(c, contrastText(c)), c).toBeGreaterThanOrEqual(4.5);
  });

  it('picks ink for light fills and white for dark ones', () => {
    expect(contrastText('#c9971c')).toBe(INK); // Y9 gold — the old 0.6 cut-off got this wrong
    expect(contrastText('#f5b301')).toBe(INK);
    expect(contrastText('#002b5c')).toBe('#ffffff');
    expect(contrastText('#fff')).toBe(INK);
  });

  it('falls back to white for non-hex input', () => {
    expect(contrastText('var(--brand)')).toBe('#ffffff');
  });

  it('shows legacy stored colours as their brand shade, passes custom ones through', () => {
    expect(formColour('#16a34a')).toBe('#3f7d3a');
    expect(formColour('#16A34A')).toBe('#3f7d3a');
    expect(formColour('#123456')).toBe('#123456');
    expect(formColour(undefined)).toBe('#5b6770');
    expect(chipStyle('#d97706')).toBe('background:#9a5800;color:#ffffff');
  });

  it('even a custom low-contrast colour gets the better of white/ink', () => {
    for (const c of ['#16a34a', '#0891b2', '#65a30d', '#d97706', '#eab308', '#14b8a6']) {
      expect(contrastRatio(c, contrastText(c)), c).toBeGreaterThanOrEqual(4.5);
    }
  });
});
