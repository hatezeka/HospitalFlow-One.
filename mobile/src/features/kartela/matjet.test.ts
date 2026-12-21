import { mundTeKorrigjohet } from './matjet';

jest.mock('../../../lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));

describe('korrigjimi i matjes (M26)', () => {
  const tani = Date.parse('2026-12-17T22:00:00Z');
  it('lejohet brenda 24 oresh', () => {
    expect(mundTeKorrigjohet({ matur_me: '2026-12-17T09:00:00Z', korrigjon_id: null }, tani)).toBe(true);
  });
  it('fshihet pas 24 oresh', () => {
    expect(mundTeKorrigjohet({ matur_me: '2026-12-16T09:08:00Z', korrigjon_id: null }, tani)).toBe(false);
  });
  it('korrigjimi vete nuk korrigjohet perseri nga lista', () => {
    expect(mundTeKorrigjohet({ matur_me: '2026-12-17T21:00:00Z', korrigjon_id: 'x' }, tani)).toBe(false);
  });
});
