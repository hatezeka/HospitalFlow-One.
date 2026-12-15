import { destinacioniINjoftimit } from './push';

jest.mock('../../../lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-notifications', () => ({}));
jest.mock('expo-router', () => ({ router: { navigate: jest.fn() } }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: null, easConfig: null } }));

describe('destinacioniINjoftimit (N3)', () => {
  it('hap vetem ftesat me id te vlefshme', () => {
    expect(destinacioniINjoftimit({ lloji: 'ftesa', id: '3F2504E0-4F89-41D3-9A0C-0305E82C3301' })).toEqual({
      ftesa: '3f2504e0-4f89-41d3-9a0c-0305e82c3301',
    });
  });

  it('injoron cdo gje tjeter (pa navigim te sajuar nga te dhenat e njoftimit)', () => {
    expect(destinacioniINjoftimit({ lloji: 'ftesa', id: '../admin' })).toBeNull();
    expect(destinacioniINjoftimit({ lloji: 'kerkese', id: '3f2504e0-4f89-41d3-9a0c-0305e82c3301' })).toBeNull();
    expect(destinacioniINjoftimit(null)).toBeNull();
    expect(destinacioniINjoftimit('ftesa')).toBeNull();
  });
});
