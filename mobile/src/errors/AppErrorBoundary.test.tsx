import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { GjuhaProvider } from '@/i18n/gjuha';
import { TemaProvider } from '@/tema/tema';

import { AppErrorBoundary } from './AppErrorBoundary';

jest.mock('@/providers/sesioni', () => ({ useSesioni: () => ({ session: null }) }));

let deshton = true;
function EkranQeDeshton() {
  if (deshton) throw new Error('detaj i brendshem qe nuk duhet te shfaqet');
  return <Text>OK</Text>;
}

const vizato = () =>
  render(
    <TemaProvider>
      <GjuhaProvider>
        <AppErrorBoundary>
          <EkranQeDeshton />
        </AppErrorBoundary>
      </GjuhaProvider>
    </TemaProvider>,
  );

describe('AppErrorBoundary', () => {
  beforeEach(() => {
    deshton = true;
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  it('shfaq ekranin e gabimit pa e treguar mesazhin e brendshem', async () => {
    await vizato();
    expect(screen.getByTestId('app-error-boundary')).toBeTruthy();
    expect(screen.queryByText(/detaj i brendshem/)).toBeNull();
  });

  it('"Provo perseri" e vizaton ekranin serish', async () => {
    await vizato();
    deshton = false;
    await fireEvent.press(screen.getByRole('button'));
    expect(screen.getByText('OK')).toBeTruthy();
  });
});
