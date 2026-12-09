import { useState } from 'react';
import { View } from 'react-native';

import { FilterChips } from '@/design-system/components/collections/Collections';
import { OpsScreen, useOpsReady } from '@/features/ops/OpsShared';
import { canOp, type Perms } from '@/features/ops/ops-access';
import { useI18n } from '@/localization/LocalizationProvider';

import { InboxPanel } from './NotificationScreens';
import { EndpointsPanel, OversightPanel, PreferencesPanel } from './SettingsPanels';
import type { CommunicationNav } from './communication-navigation';

type Panel = 'inbox' | 'history' | 'preferences' | 'endpoints' | 'oversight';
export function communicationPanels(permissions: Perms): readonly Panel[] {
  const panels: Panel[] = [];
  if (canOp(permissions, 'listNotificationInbox')) panels.push('inbox', 'history');
  if (canOp(permissions, 'listNotificationPreferences')) panels.push('preferences');
  if (canOp(permissions, 'listMyNotificationEndpoints')) panels.push('endpoints');
  if (canOp(permissions, 'readCommunicationOperationalAudit') || canOp(permissions, 'readNotificationRealtimeMetrics')) panels.push('oversight');
  return panels;
}

export function CommunicationHubScreen({ nav }: { readonly nav: CommunicationNav }) {
  const { t } = useI18n();
  const { permissions } = useOpsReady();
  const panels = communicationPanels(permissions);
  const [selected, setSelected] = useState<Panel>('inbox');
  const active = panels.includes(selected) ? selected : panels[0];
  return (
    <OpsScreen nav={nav} workspace="notifications" allowed={active !== undefined} title={t('workspace.notifications.title')} testID="screen-communication">
      {active ? (
        <View style={{ gap: 16 }}>
          {panels.length > 1 ? (
            <FilterChips label={t('workspace.notifications.title')} selected={[active]} onChange={(next) => { const choice = next.at(-1); if (choice) setSelected(choice); }}
              options={panels.map((value) => ({ value, label: t('comm.' + value as 'comm.inbox') }))} testID="comm-panel" />
          ) : null}
          {active === 'inbox' || active === 'history' ? <InboxPanel history={active === 'history'} nav={nav} key={active} /> : null}
          {active === 'preferences' ? <PreferencesPanel /> : null}
          {active === 'endpoints' ? <EndpointsPanel /> : null}
          {active === 'oversight' ? <OversightPanel /> : null}
        </View>
      ) : null}
    </OpsScreen>
  );
}
