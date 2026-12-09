import { SecondaryButton } from '@/design-system/components/Button';
import { canOp } from '@/features/ops/ops-access';
import { useI18n } from '@/localization/LocalizationProvider';
import { useSession } from '@/session/SessionProvider';

import { useCommunication } from './CommunicationProvider';
import { useCommunicationNav } from './communication-navigation';

export function InboxShortcut() {
  const context = useCommunication();
  const session = useSession();
  if (!context || session.status !== 'ready' || !canOp(session.permissions, 'listNotificationInbox')) return null;
  return <InboxLink count={context.inbox.unread} />;
}

function InboxLink({ count }: { readonly count: number | null }) {
  const nav = useCommunicationNav();
  const { t } = useI18n();
  return <SecondaryButton label={count === null ? t('comm.inbox') : t('comm.unread', { count })} onPress={nav.hub} testID="comm-unread-shortcut" />;
}
