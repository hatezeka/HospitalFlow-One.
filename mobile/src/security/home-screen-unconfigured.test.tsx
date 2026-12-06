/**
 * MOB-STAB-06/10: with no authentication configuration, the legacy home
 * screen fails closed. No Supabase client is created, no login form is
 * offered and no business data can be requested.
 */
import { render, screen } from '@testing-library/react-native';

const mockCreateClient = jest.fn();
jest.mock('@supabase/supabase-js', () => ({ createClient: mockCreateClient }));

delete process.env.EXPO_PUBLIC_SUPABASE_URL;
delete process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

// eslint-disable-next-line @typescript-eslint/no-require-imports -- must load after the environment is cleared
const HomeScreen = require('../legacy/LegacyCleaningRequestsScreen').default as React.ComponentType;

function withDeviceLocale(tag: string) {
  const real = Intl.DateTimeFormat.prototype.resolvedOptions;
  return jest.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
    return { ...real.call(this), locale: tag };
  });
}

afterEach(() => jest.restoreAllMocks());

describe('home screen without authentication configuration', () => {
  it('shows a value-free configuration error and never offers sign-in', async () => {
    withDeviceLocale('sq-AL');
    await render(<HomeScreen />);
    expect(screen.getByText('Identifikimi nuk është i disponueshëm')).toBeTruthy();
    expect(screen.getByText('Konfigurimi i identifikimit mungon ose është i pavlefshëm. Hyrja është e çaktivizuar.')).toBeTruthy();
    expect(screen.getByRole('header')).toBeTruthy();
    expect(
      screen.getByText(
        'EXPO_PUBLIC_SUPABASE_URL: missing; EXPO_PUBLIC_SUPABASE_ANON_KEY: missing',
      ),
    ).toBeTruthy();
    expect(screen.queryByPlaceholderText('Shkruaj emailin')).toBeNull();
    expect(screen.queryByText('Dil nga llogaria')).toBeNull();
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it('P16.02: presents the same fail-closed message from the English resources', async () => {
    withDeviceLocale('en-GB');
    await render(<HomeScreen />);
    expect(screen.getByRole('header', { name: 'Sign-in is not available' })).toBeTruthy();
    expect(screen.getByText('Sign-in configuration is missing or invalid. Sign-in is disabled.')).toBeTruthy();
    expect(screen.queryByPlaceholderText('Shkruaj emailin')).toBeNull();
    expect(mockCreateClient).not.toHaveBeenCalled();
  });
});
