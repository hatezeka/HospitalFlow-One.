import { MESAZHET, eshteGabimRrjeti, gabimNgaServeri, mesazhIGabimit } from './gabimiIServerit';

describe('mesazhIGabimit (UX-S0, R-10)', () => {
  it('mban mesazhin shqip te serverit per 42501', () => {
    expect(mesazhIGabimit({ code: '42501', message: 'Nuk ke leje për këtë veprim.' })).toBe('Nuk ke leje për këtë veprim.');
  });

  it('zevendeson mesazhin teknik te RLS', () => {
    expect(mesazhIGabimit({ code: '42501', message: 'new row violates row-level security policy for table "x"' })).toBe(MESAZHET.leje);
    expect(mesazhIGabimit({ message: 'permission denied for function foo' })).toBe(MESAZHET.leje);
  });

  it('njeh sesionin e skaduar', () => {
    expect(mesazhIGabimit({ code: 'PGRST301', message: 'JWT expired' })).toBe(MESAZHET.sesioni);
    expect(mesazhIGabimit({ message: 'Invalid Refresh Token: Refresh Token Not Found' })).toBe(MESAZHET.sesioni);
  });

  it('njeh mungesen e lidhjes', () => {
    expect(mesazhIGabimit({ message: 'TypeError: Failed to fetch' })).toBe(MESAZHET.rrjeti);
    expect(eshteGabimRrjeti({ message: 'Network request failed' })).toBe(true);
    expect(eshteGabimRrjeti({ message: 'Nuk ke leje' })).toBe(false);
  });

  it('funksioni qe mungon nuk thote me "migrimi M6"', () => {
    const m = mesazhIGabimit({ code: 'PGRST202', message: 'Could not find the function public.x in the schema cache' });
    expect(m).toBe(MESAZHET.joAktiv);
    expect(m).not.toMatch(/M6/);
  });

  it('perdor rezerven kur nuk ka mesazh, pa sukses te rreme', () => {
    expect(mesazhIGabimit(null, 'Dhomat nuk u lexuan.')).toBe('Dhomat nuk u lexuan.');
    expect(mesazhIGabimit({})).toBe(MESAZHET.pergjithshem);
    expect(gabimNgaServeri({ message: 'Kërkesa u mor nga dikush tjetër.' }).message).toBe('Kërkesa u mor nga dikush tjetër.');
  });
});
