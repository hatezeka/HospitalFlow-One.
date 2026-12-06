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
const HomeScreen = require('../app/index').default as React.ComponentType;

describe('home screen without authentication configuration', () => {
  it('shows a value-free configuration error and never offers sign-in', async () => {
    await render(<HomeScreen />);
    expect(screen.getByText('Identifikimi nuk është i disponueshëm')).toBeTruthy();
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
});
