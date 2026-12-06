export const emergencyHandoverOperations = new Set([
  'GET /api/v1/hospitals/emergency-team/cases/{incomingId}/handover/evidence',
  'GET /api/v1/hospitals/emergency-team/cases/{incomingId}/handover/reviews',
  'GET /api/v1/hospitals/emergency-team/cases/{incomingId}/handover/revisions',
  'GET /api/v1/hospitals/emergency-team/cases/{incomingId}/handover/transfer',
  'GET /api/v1/hospitals/emergency-team/handovers',
  'POST /api/v1/hospitals/emergency-team/cases/{incomingId}/handover/acceptance',
  'POST /api/v1/hospitals/emergency-team/cases/{incomingId}/handover/reviews',
]);
