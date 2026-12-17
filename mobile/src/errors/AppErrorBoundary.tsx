import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Platform, View } from 'react-native';

import { Gabim } from '@/features/kujdesi/ui';
import { useGjuha } from '@/i18n/gjuha';
import { useTema } from '@/tema/tema';

import { eshteGabimNgarkimi, ringarkoNjeHere } from './ngarkimi';

type Props = {
  readonly children: ReactNode;
  /** Per raportim te ardhshem gabimesh. Nuk duhet te dergoje te dhena pacientesh. */
  readonly onError?: (error: Error, info: ErrorInfo) => void;
};
type State = { readonly failed: boolean; readonly ngarkim: boolean };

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
  state: State = { failed: false, ngarkim: false };

  static getDerivedStateFromError(error: unknown): State {
    return { failed: true, ngarkim: eshteGabimNgarkimi(error) };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    this.props.onError?.(error, info);
    // Web: skedari i ekranit mungon (zakonisht pas nje publikimi te ri). Ringarkimi merr versionin e ri.
    if (eshteGabimNgarkimi(error)) ringarkoNjeHere();
  }

  private retry = () => {
    // Ne web, "Provo perseri" per nje ekran qe s'u ngarkua e ringarkon faqen; sesioni mbetet i ruajtur.
    if (this.state.ngarkim && Platform.OS === 'web' && typeof window !== 'undefined') {
      window.location.reload();
      return;
    }
    this.setState({ failed: false, ngarkim: false });
  };

  render() {
    if (this.state.failed) return <EkraniIGabimit onProvo={this.retry} />;
    return this.props.children;
  }
}
