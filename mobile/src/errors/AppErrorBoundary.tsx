import { Component, type ErrorInfo, type ReactNode } from 'react';
import { View } from 'react-native';

import { Gabim } from '@/features/kujdesi/ui';
import { useGjuha } from '@/i18n/gjuha';
import { useTema } from '@/tema/tema';

type Props = {
  readonly children: ReactNode;
  /** Per raportim te ardhshem gabimesh. Nuk duhet te dergoje te dhena pacientesh. */
  readonly onError?: (error: Error, info: ErrorInfo) => void;
};
type State = { readonly failed: boolean };

function EkraniIGabimit({ onProvo }: { onProvo: () => void }) {
  const { c } = useTema();
  const { t } = useGjuha();
  return (
    <View style={{ flex: 1, backgroundColor: c.background, justifyContent: 'center' }} testID="app-error-boundary">
      <Gabim mesazhi={t('m5_crash_body')} onProvo={onProvo} />
    </View>
  );
}

/**
 * Ide nga P16.01: nese nje ekran deshton gjate vizatimit, aplikacioni nuk
 * mbetet i bardhe; shfaqet nje mesazh me "Provo perseri". Vete gabimi nuk
 * shfaqet kurre, sepse mund te permbaje te dhena qe perdoruesi s'duhet t'i shohe.
 */
export class AppErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    this.props.onError?.(error, info);
  }

  private retry = () => this.setState({ failed: false });

  render() {
    if (this.state.failed) return <EkraniIGabimit onProvo={this.retry} />;
    return this.props.children;
  }
}
