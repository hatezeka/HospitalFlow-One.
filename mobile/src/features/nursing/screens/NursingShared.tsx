/**
 * Building blocks shared by the Nurse screens (P16.05). They arrange P16.02
 * components and reuse the P16.04 resource states; no new visual system.
 */
import type { ReactNode } from 'react';

import { AppText } from '@/design-system/components/AppText';
import { AccessDenied, AuthorizedScreen, useReady } from '@/navigation/screens/WorkspaceScreens';
import { ScreenTitle } from '@/navigation/screens/shared';
import { canEnterWorkspace } from '@/navigation/workspace-catalog';

import { CommandRunner, type CommandChoice } from '../../care/CommandRunner';
import { sameAction, useNursingApi, type ActionResult, type NursingAction } from '../nursing-api';
import type { NursingOperationKey } from '../nursing-contracts';
import { can } from '../nursing-presentation';

/** Navigation targets of the Nurse workspace (provided by the routes). */
export type NursingNav = {
  readonly home: () => void;
  readonly chooser: () => void;
  readonly account: () => void;
  readonly tasks: () => void;
  readonly task: (taskId: string) => void;
  readonly patients: () => void;
  readonly patient: (patientId: string, recordCode: string) => void;
  readonly review: (reviewId: string) => void;
  readonly history: () => void;
  /** P16.06: nurse-assisted cleaning request for an encounter (Cleaning workspace). */
  readonly cleaningRequest?: (encounterId: string) => void;
};

export function useNursingAccess() {
  const ready = useReady();
  const permissions = ready?.permissions ?? null;
  return {
    ready,
    permissions,
    entered: ready !== null && canEnterWorkspace(permissions, 'nursing'),
    can: (key: NursingOperationKey) => can(permissions, key),
  };
}

/**
 * Screen frame for every Nurse route: shared header, and "access denied"
 * (with no data request) when the workspace or the operation the screen
 * needs is not allowed. Data hooks live only in children rendered here.
 */
export function NursingScreen({
  nav,
  requires,
  title,
  subtitle,
  testID,
  children,
}: {
  readonly nav: NursingNav;
  readonly requires: NursingOperationKey;
  readonly title: string;
  readonly subtitle?: string;
  readonly testID: string;
  readonly children: ReactNode;
}) {
  const access = useNursingAccess();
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

export { CONFLICT_CODES } from '../../care/CommandRunner';

export type ActionChoice = CommandChoice<NursingAction>;

/** The Nurse runner: the shared `CommandRunner` bound to the nursing commands (same texts and testIDs as before). */
export function ActionRunner(props: {
  readonly choices: readonly ActionChoice[];
  readonly onConfirmed: (action: NursingAction, result: ActionResult) => void;
  readonly onRefresh: () => void;
  readonly refreshing: boolean;
  readonly testID: string;
}) {
  const api = useNursingApi();
  return <CommandRunner<NursingAction, ActionResult> run={api.run} same={sameAction} text="nursing" {...props} />;
}

export function Caption({ children, testID }: { readonly children: string; readonly testID?: string }) {
  return (
    <AppText variant="caption" tone="secondary" testID={testID}>
      {children}
    </AppText>
  );
}
