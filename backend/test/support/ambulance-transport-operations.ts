import { ambulancePath } from '../../src/modules/ambulance-management/ambulance-contracts.js';

export const transportOperations = new Set<string>([
  'GET ' + ambulancePath + '/missions/{missionId}/location',
  'GET ' + ambulancePath + '/missions/{missionId}/trajectory',
  'GET ' + ambulancePath + '/missions/{missionId}/scene',
  'GET ' + ambulancePath + '/missions/{missionId}/transport',
  'GET ' + ambulancePath + '/missions/{missionId}/transport-history',
  'GET ' + ambulancePath + '/missions/{missionId}/patient-encounter',
  'GET ' + ambulancePath + '/missions/{missionId}/prehospital-evidence',
  'GET ' + ambulancePath + '/missions/{missionId}/handover',
  'GET ' + ambulancePath + '/missions/{missionId}/handover/revisions',
  'GET ' + ambulancePath + '/shifts/{shiftId}/recovery',
  'POST ' + ambulancePath + '/missions/{missionId}/location',
  'POST ' + ambulancePath + '/missions/{missionId}/scene',
  'POST ' + ambulancePath + '/missions/{missionId}/scene/arrive',
  'POST ' + ambulancePath + '/missions/{missionId}/patient-encounter',
  'POST ' + ambulancePath + '/missions/{missionId}/pickup',
  'POST ' + ambulancePath + '/missions/{missionId}/transport/start',
  'POST ' + ambulancePath + '/missions/{missionId}/destination',
  'POST ' + ambulancePath + '/missions/{missionId}/destination/arrive',
  'POST ' + ambulancePath + '/missions/{missionId}/eta',
  'POST ' + ambulancePath + '/missions/{missionId}/prearrival',
  'POST ' +
    ambulancePath +
    '/missions/{missionId}/prehospital-evidence/assessments',
  'POST ' +
    ambulancePath +
    '/missions/{missionId}/prehospital-evidence/interventions',
  'POST ' + ambulancePath + '/missions/{missionId}/support',
  'POST ' + ambulancePath + '/support-requests/{supportRequestId}/withdraw',
  'POST ' + ambulancePath + '/missions/{missionId}/handover/prepare',
  'POST ' + ambulancePath + '/missions/{missionId}/handover/submit',
  'POST ' + ambulancePath + '/missions/{missionId}/handover/clarifications',
  'POST ' + ambulancePath + '/missions/{missionId}/complete',
  'POST ' + ambulancePath + '/missions/{missionId}/no-transport',
  'POST ' + ambulancePath + '/shifts/{shiftId}/recovery/inspections',
  'POST ' + ambulancePath + '/shifts/{shiftId}/recovery/confirm',
]);
