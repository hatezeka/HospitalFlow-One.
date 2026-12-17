import { dilNgaLlogaria, type AuthPerDalje } from './dalja';

const ok = { error: null };

describe('dilNgaLlogaria', () => {
  beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  it('del ne server dhe pastron gjendjen', async () => {
    const signOut = jest.fn().mockResolvedValue(ok);
    const pastro = jest.fn();
    await expect(dilNgaLlogaria({ signOut }, pastro)).resolves.toBe('server');
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(pastro).toHaveBeenCalledTimes(1);
  });

  it('kur serveri kthen gabim, sesioni hiqet te pajisja', async () => {
    const signOut = jest.fn().mockResolvedValueOnce({ error: { message: 'Failed to fetch' } }).mockResolvedValue(ok);
    const pastro = jest.fn();
    await expect(dilNgaLlogaria({ signOut }, pastro)).resolves.toBe('lokale');
    expect(signOut).toHaveBeenLastCalledWith({ scope: 'local' });
    expect(pastro).toHaveBeenCalledTimes(1);
  });

  it('kur signOut hedh gabim, dalja vazhdon', async () => {
    const signOut = jest.fn().mockRejectedValueOnce(new Error('Network request failed')).mockResolvedValue(ok);
    const pastro = jest.fn();
    await expect(dilNgaLlogaria({ signOut }, pastro)).resolves.toBe('lokale');
    expect(pastro).toHaveBeenCalledTimes(1);
  });

  it('kur serveri nuk pergjigjet kurre, nuk ngec: afati e perfundon daljen', async () => {
    const pafund = new Promise<never>(() => undefined);
    const auth: AuthPerDalje = { signOut: jest.fn(() => pafund) };
    const pastro = jest.fn();
    await expect(dilNgaLlogaria(auth, pastro, 20)).resolves.toBe('lokale');
    expect(auth.signOut).toHaveBeenLastCalledWith({ scope: 'local' });
    expect(pastro).toHaveBeenCalledTimes(1);
  });
});
