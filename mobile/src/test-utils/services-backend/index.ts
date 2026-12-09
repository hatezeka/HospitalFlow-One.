/**
 * Labelled MOCK: the shared synthetic backend of the P16.08 hospital
 * services. `createServicesBackend` composes the contract-enforcing core
 * (routing through the generated OPERATIONS, authorization, idempotency,
 * cursor pages, request validation and response self-check against the
 * pinned OpenAPI) with the area modules. P16.08-A installs Internal
 * Transport; P16.08-B installs Equipment and Maintenance on the SAME
 * canonical asset and reservation rows; P16.08-C installs Laboratory, whose
 * processing runs reserve canonical analyzers of the Equipment registry;
 * P16.08-D installs Radiology, whose schedules take interval reservations of
 * canonical modalities and link Internal Transport journeys; P16.08-E
 * installs Pharmacy (stock, FEFO reservations, preparation, issue and
 * receipt; no canonical equipment). P16.08-F installs Nutrition (catalog,
 * periods and offers with server-held capacity, the patient dietary context
 * and its version, eligibility, preparation, issue, delivery and receipt; no
 * canonical equipment), sharing Org / Care state through `core.shared`.
 *
 * It is a test double only: it does not prove backend, authorization or
 * clinical behaviour.
 */
import { createServicesCore, type ServiceActor } from './core';
import { installEquipment } from './equipment';
import { installLaboratory } from './laboratory';
import { installNutrition } from './nutrition';
import { installPharmacy } from './pharmacy';
import { installRadiology } from './radiology';
import { installTransport } from './transport';

export { SERVICES_API_BASE, fixedId, isUuid, schemaViolation, type ServiceActor, type SyntheticRequest, type Reply } from './core';
export { IT, IT_ACTORS, IT_CODES, IT_PREFIX } from './transport';
export { EQ, EQ_ACTORS, EQ_CODES, EQ_PREFIX } from './equipment';
export { LAB, LAB_ACTORS, LAB_CODES, LAB_PREFIX } from './laboratory';
export { RAD, RAD_ACTORS, RAD_CODES, RAD_PREFIX } from './radiology';
export { PH, PH_ACTORS, PH_CODES, PH_PREFIX } from './pharmacy';
export { NU, NU_ACTORS, NU_CODES, NU_PREFIX } from './nutrition';

export function createServicesBackend(options: { readonly actor: ServiceActor; readonly zones?: Readonly<Record<string, string>> }) {
  const core = createServicesCore(options);
  const transport = installTransport(core);
  // Installed after Transport: it adopts the transport-seeded canonical assets (same rows, same identifiers).
  const equipment = installEquipment(core);
  // Installed after Equipment: it seeds its analyzers into the canonical registry with fixed identifiers.
  const laboratory = installLaboratory(core, equipment);
  // Installed last: it reads the canonical registry (Equipment) and the journeys (Transport); its modalities are seeded lazily.
  const radiology = installRadiology(core, equipment, transport);
  // Installed after Radiology: fixed identifiers and instants only, so no other area's identifiers or clock move.
  const pharmacy = installPharmacy(core);
  // Installed after Pharmacy: fixed identifiers (`5e76…`) and seeded instants only, so no other area's identifiers or clock move.
  const nutrition = installNutrition(core);
  return { ...core, transport, equipment, laboratory, radiology, pharmacy, nutrition };
}

export type ServicesBackend = ReturnType<typeof createServicesBackend>;
