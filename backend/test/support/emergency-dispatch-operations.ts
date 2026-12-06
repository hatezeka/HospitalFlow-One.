import { dispatchPath } from '../../src/modules/emergency-dispatch/dispatch-contracts.js';

export const dispatchOperations = new Set([
  'POST ' + dispatchPath + '/cases',
  'POST ' + dispatchPath + '/cases/{caseId}/locations',
  'PATCH ' + dispatchPath + '/cases/{caseId}/coordination',
  'POST ' + dispatchPath + '/cases/{caseId}/classifications',
  'POST ' + dispatchPath + '/cases/{caseId}/missions',
  'POST ' + dispatchPath + '/cases/{caseId}/missions/link',
  'POST ' + dispatchPath + '/cases/{caseId}/missions/{missionId}/reassign',
  'POST ' + dispatchPath + '/cases/{caseId}/missions/{missionId}/cancel',
  'POST ' + dispatchPath + '/cases/{caseId}/missions/{missionId}/support',
  'POST ' + dispatchPath + '/cases/{caseId}/missions/{missionId}/sharing',
  'POST ' +
    dispatchPath +
    '/cases/{caseId}/missions/{missionId}/sharing/{grantId}/revoke',
  'POST ' + dispatchPath + '/cases/{caseId}/close',
  'POST ' + dispatchPath + '/cases/{caseId}/missions/{missionId}/messages',
  'POST ' +
    dispatchPath +
    '/cases/{caseId}/missions/{missionId}/messages/{messageId}/acknowledge',
  'GET ' + dispatchPath + '/cases',
  'GET ' + dispatchPath + '/cases/{caseId}',
  'GET ' + dispatchPath + '/cases/{caseId}/locations',
  'GET ' + dispatchPath + '/cases/{caseId}/missions',
  'GET ' + dispatchPath + '/cases/{caseId}/history',
  'GET ' + dispatchPath + '/available-ambulances',
  'GET ' + dispatchPath + '/cases/{caseId}/missions/{missionId}',
  'GET ' + dispatchPath + '/cases/{caseId}/missions/{missionId}/location',
  'GET ' + dispatchPath + '/cases/{caseId}/missions/{missionId}/trajectory',
  'GET ' + dispatchPath + '/cases/{caseId}/missions/{missionId}/sharing',
  'GET ' + dispatchPath + '/cases/{caseId}/missions/{missionId}/messages',
]);
