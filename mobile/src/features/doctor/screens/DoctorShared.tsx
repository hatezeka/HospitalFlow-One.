/**
 * Building blocks shared by the Doctor screens (P16.05, MOB-CARE-09..13).
 * They arrange P16.02 components, reuse the P16.04 resource states and the
 * shared professional `CommandRunner`; no new visual system and no second
 * workflow engine.
 */
import type { ReactNode } from 'react';

import { AppText } from '@/design-system/components/AppText';
import { AccessDenied, AuthorizedScreen, useReady } from '@/navigation/screens/WorkspaceScreens';
import { ScreenTitle } from '@/navigation/screens/shared';
import { canEnterWorkspace } from '@/navigation/workspace-catalog';

import { CommandRunner, type CommandChoice } from '../../care/CommandRunner';
import { sameDoctorAction, useDoctorApi, type DoctorAction, type DoctorActionResult } from '../doctor-api';
import type { DoctorOperationKey } from '../doctor-contracts';
import { canDoctor } from '../doctor-presentation';

/** Navigation targets of the Doctor workspace (provided by the routes). */
export type DoctorNav = {
  readonly home: () => void;
  readonly chooser: () => void;
  readonly account: () => void;
  readonly inbox: () => void;
  readonly history: () => void;
  readonly review: (reviewId: string) => void;
  readonly responses: (reviewId: string) => void;
  readonly patients: () => void;
  readonly patient: (patientId: string, recordCode: string) => void;
};

export function useDoctorAccess() {
  const ready = useReady();
  const permissions = ready?.permissions ?? null;
  return {
    ready,
    permissions,
    // F-01 + F-02: hospital-scoped professional doctor codes, never patient self-service.
    entered: ready !== null && canEnterWorkspace(permissions, 'doctor'),
    can: (key: DoctorOperationKey) => canDoctor(permissions, key),
  };
}

/**
 * Screen frame for every Doctor route: shared header, and "access denied"
 * (with no data request) when the workspace or the operation the screen
 * needs is not allowed. Data hooks live only in children rendered here.
 */
export function DoctorScreen({
  nav,
  requires,
  title,
  subtitle,
  testID,
  children,
}: {
  readonly nav: DoctorNav;
  readonly requires: DoctorOperationKey;
  readonly title: string;
  readonly subtitle?: string;
  readonly testID: string;
  readonly children: ReactNode;
}) {
  const access = useDoctorAccess();
  if (!access.ready) return null;
  if (!access.entered || !access.can(requires)) {
    return (
      <AuthorizedScreen onOpenAccount={nav.account} testID={`${testID}-denied`}>
        <AccessDenied onGoHome={nav.chooser} />
      </AuthorizedScreen>
    );
  }
  return (
    <AuthorizedScreen onOpenAccount={nav.account} testID={testID}>
      <ScreenTitle title={title} subtitle={subtitle} />
      {children}
    </AuthorizedScreen>
  );
}

export type DoctorChoice = CommandChoice<DoctorAction>;

/** The Doctor runner: the shared `CommandRunner` bound to the doctor commands. */
export function DoctorActionRunner(props: {
  readonly choices: readonly DoctorChoice[];
  readonly onConfirmed: (action: DoctorAction, result: DoctorActionResult) => void;
  readonly onRefresh: () => void;
  readonly refreshing: boolean;
  readonly testID: string;
}) {
  const api = useDoctorApi();
  return <CommandRunner<DoctorAction, DoctorActionResult> run={api.run} same={sameDoctorAction} text="doctor" {...props} />;
}

export function Caption({ children, testID }: { readonly children: string; readonly testID?: string }) {
  return (
    <AppText variant="caption" tone="secondary" testID={testID}>
      {children}
    </AppText>
  );
}
