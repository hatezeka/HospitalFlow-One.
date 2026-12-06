/**
 * Web colour-scheme hook after the P16.01.01 lint correction: static
 * rendering keeps the deterministic 'light' value; the client uses the
 * platform scheme without setting state inside an effect.
 */
import { Text } from 'react-native';
import { render, screen } from '@testing-library/react-native';

import { useColorScheme } from '@/hooks/use-color-scheme.web';

// react-dom ships no type declarations here; only renderToString is needed.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- untyped server renderer
const { renderToString } = require('react-dom/server') as {
  renderToString: (element: React.ReactElement) => string;
};

jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: () => 'dark',
}));

function Probe() {
  return <Text testID="scheme">{String(useColorScheme())}</Text>;
}

describe('useColorScheme (web)', () => {
  it('returns the platform scheme on the client', async () => {
    await render(<Probe />);
    expect(screen.getByTestId('scheme')).toHaveTextContent('dark');
  });

  it('returns light during static (server) rendering', () => {
    expect(renderToString(<Probe />)).toContain('light');
  });
});
