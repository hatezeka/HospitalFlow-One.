import { isShowcaseEnabled } from './app-config';

describe('development showcase gate', () => {
  it('can never be enabled in a release build', () => {
    expect(isShowcaseEnabled(false, undefined)).toBe(false);
    expect(isShowcaseEnabled(false, 'true')).toBe(false);
  });
  it('is on in development unless explicitly disabled', () => {
    expect(isShowcaseEnabled(true, undefined)).toBe(true);
    expect(isShowcaseEnabled(true, 'false')).toBe(false);
  });
});
