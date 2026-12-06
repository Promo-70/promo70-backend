import { normalizeCode } from './code.js';

describe('normalizeCode', () => {
  it.each([
    ['90915-YZZE1', '90915YZZE1'],
    [' 90915 yzze1 ', '90915YZZE1'],
    ['oc-1196', 'OC1196'],
    ['W 712/75', 'W712/75'],
    ['ab\t-\ncd', 'ABCD'],
  ])('normaliza %j como %j', (input, expected) => {
    expect(normalizeCode(input)).toBe(expected);
  });

  it('returns empty when there are only hyphens and spaces', () => {
    expect(normalizeCode(' - - ')).toBe('');
  });
});
