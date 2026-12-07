import {
  Body,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import { HospitalApiController } from '../../http/api-routes.js';
import { requireIdempotencyKey } from '../../http/idempotency-key.js';
import { successResponse } from '../../http/response-dto.js';
import { RequireAllPermissions } from '../authorization/permission-requirements.js';
import { emptyQuery } from '../workflow/workflow-contracts.js';
import * as dto from './nutrition-contracts.js';
import { documentNutritionCommand } from './nutrition-contracts.js';
import { NutritionOperationsService } from './nutrition-operations.service.js';

@HospitalApiController('nutrition')
export class NutritionInventoryCommandsController {
  constructor(
    @Inject(NutritionOperationsService)
    private readonly operations: NutritionOperationsService,
  ) {}

  @Post('policy')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.policy.manage')
  @documentNutritionCommand(
    'configurePolicyNutrition',
    'Configure policy',
    dto.hospitalIdResult,
  )
  async configurePolicy(
    @Req() request: Request,

    @Body({ schema: dto.configurePolicyBody })
    body: z.output<typeof dto.configurePolicyBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.policy.manage'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.configure_policy(${h}::uuid, ${body.specializationId}::uuid, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.hospitalIdResult, { hospitalId: id });
  }

  @Post('allergens')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.allergen.manage')
  @documentNutritionCommand(
    'configureAllergenNutrition',
    'Configure allergen',
    dto.allergenIdResult,
  )
  async configureAllergen(
    @Req() request: Request,

    @Body({ schema: dto.configureAllergenBody })
    body: z.output<typeof dto.configureAllergenBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.allergen.manage'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.configure_allergen(${h}::uuid, ${body.code}::text, ${body.label}::text, ${body.sourceReference}::text, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.allergenIdResult, { allergenId: id });
  }

  @Post('ingredients')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.ingredient.manage')
  @documentNutritionCommand(
    'configureIngredientNutrition',
    'Configure ingredient',
    dto.ingredientIdResult,
  )
  async configureIngredient(
    @Req() request: Request,

    @Body({ schema: dto.configureIngredientBody })
    body: z.output<typeof dto.configureIngredientBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.ingredient.manage'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.configure_ingredient(${h}::uuid, ${body.code}::text, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.ingredientIdResult, {
      ingredientId: id,
    });
  }

  @Post('ingredients/:ingredientId/revisions')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.ingredient.manage')
  @documentNutritionCommand(
    'publishIngredientNutrition',
    'Publish ingredient',
    dto.ingredientRevisionIdResult,
  )
  async publishIngredient(
    @Req() request: Request,
    @Param({ schema: dto.publishIngredientPath })
    path: z.output<typeof dto.publishIngredientPath>,
    @Body({ schema: dto.publishIngredientBody })
    body: z.output<typeof dto.publishIngredientBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.ingredient.manage'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.publish_ingredient(${h}::uuid, ${path.ingredientId}::uuid, ${body.label}::text, ${body.declarationsComplete}::boolean, ${body.sourceReference}::text, ${JSON.stringify(body.declarations)}::jsonb, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.ingredientRevisionIdResult, {
      ingredientRevisionId: id,
    });
  }

  @Post('diets')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.catalog.manage')
  @documentNutritionCommand(
    'configureDietNutrition',
    'Configure diet',
    dto.dietIdResult,
  )
  async configureDiet(
    @Req() request: Request,

    @Body({ schema: dto.configureDietBody })
    body: z.output<typeof dto.configureDietBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.catalog.manage'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.configure_diet(${h}::uuid, ${body.code}::text, ${body.label}::text, ${body.sourceReference}::text, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.dietIdResult, { dietId: id });
  }

  @Post('meals')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.catalog.manage')
  @documentNutritionCommand(
    'configureMealNutrition',
    'Configure meal',
    dto.mealIdResult,
  )
  async configureMeal(
    @Req() request: Request,

    @Body({ schema: dto.configureMealBody })
    body: z.output<typeof dto.configureMealBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.catalog.manage'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.configure_meal(${h}::uuid, ${body.code}::text, ${body.active}::boolean, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.mealIdResult, { mealId: id });
  }

  @Post('meals/:mealId/revisions')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.catalog.manage')
  @documentNutritionCommand(
    'publishMealNutrition',
    'Publish meal',
    dto.mealRevisionIdResult,
  )
  async publishMeal(
    @Req() request: Request,
    @Param({ schema: dto.publishMealPath })
    path: z.output<typeof dto.publishMealPath>,
    @Body({ schema: dto.publishMealBody })
    body: z.output<typeof dto.publishMealBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.catalog.manage'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.publish_meal(${h}::uuid, ${path.mealId}::uuid, ${body.label}::text, ${body.categoryCode}::text, ${body.textureCode}::text, ${body.compositionComplete}::boolean, ${body.declarationsComplete}::boolean, ${body.sourceReference}::text, ${body.ingredientRevisionIds}::uuid[], ${body.dietIds}::uuid[], ${JSON.stringify(body.declarations)}::jsonb, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.mealRevisionIdResult, {
      mealRevisionId: id,
    });
  }

  @Post('departments/:departmentId/periods')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.menu.manage')
  @documentNutritionCommand(
    'configurePeriodNutrition',
    'Configure period',
    dto.serviceIdResult,
  )
  async configurePeriod(
    @Req() request: Request,
    @Param({ schema: dto.configurePeriodPath })
    path: z.output<typeof dto.configurePeriodPath>,
    @Body({ schema: dto.configurePeriodBody })
    body: z.output<typeof dto.configurePeriodBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.menu.manage'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.configure_period(${h}::uuid, ${path.departmentId}::uuid, ${body.serviceDate}::date, ${body.periodCode}::text, ${body.startsAt}::text, ${body.endsAt}::text, ${body.active}::boolean, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.serviceIdResult, { serviceId: id });
  }

  @Post('periods/:serviceId/offers')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.menu.manage', 'nutrition.capacity.manage')
  @documentNutritionCommand(
    'configureOfferNutrition',
    'Configure offer',
    dto.offerIdResult,
  )
  async configureOffer(
    @Req() request: Request,
    @Param({ schema: dto.configureOfferPath })
    path: z.output<typeof dto.configureOfferPath>,
    @Body({ schema: dto.configureOfferBody })
    body: z.output<typeof dto.configureOfferBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.menu.manage', 'nutrition.capacity.manage'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.configure_offer(${h}::uuid, ${path.serviceId}::uuid, ${body.mealRevisionId}::uuid, ${body.capacity}::integer, ${body.active}::boolean, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.offerIdResult, { offerId: id });
  }

  @Post('patients/:patientId/encounters/:encounterId/diet-authorizations')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.diet.authorize')
  @documentNutritionCommand(
    'authorizeDietNutrition',
    'Authorize diet',
    dto.authorizationIdResult,
  )
  async authorizeDiet(
    @Req() request: Request,
    @Param({ schema: dto.authorizeDietPath })
    path: z.output<typeof dto.authorizeDietPath>,
    @Body({ schema: dto.authorizeDietBody })
    body: z.output<typeof dto.authorizeDietBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.diet.authorize'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.authorize_diet(${h}::uuid, ${path.patientId}::uuid, ${path.encounterId}::uuid, ${body.dietId}::uuid, ${body.validUntil ?? null}::text, ${body.sourceReference}::text, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.authorizationIdResult, {
      authorizationId: id,
    });
  }

  @Post('patients/:patientId/encounters/:encounterId/restrictions')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.restriction.manage')
  @documentNutritionCommand(
    'recordRestrictionNutrition',
    'Record restriction',
    dto.restrictionIdResult,
  )
  async recordRestriction(
    @Req() request: Request,
    @Param({ schema: dto.recordRestrictionPath })
    path: z.output<typeof dto.recordRestrictionPath>,
    @Body({ schema: dto.recordRestrictionBody })
    body: z.output<typeof dto.recordRestrictionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.restriction.manage'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.record_restriction(${h}::uuid, ${path.patientId}::uuid, ${path.encounterId}::uuid, ${body.kind}::hospitalflow_nutrition.restriction_kind, ${body.ingredientId ?? null}::uuid, ${body.allergenId ?? null}::uuid, ${body.policyCode ?? null}::text, ${body.validFrom ?? null}::text, ${body.validUntil ?? null}::text, ${body.replacesId ?? null}::uuid, ${body.sourceReference}::text, ${body.contextVersion}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.restrictionIdResult, {
      restrictionId: id,
    });
  }

  @Post(
    'patients/:patientId/encounters/:encounterId/restrictions/:restrictionId/revocation',
  )
  @HttpCode(200)
  @RequireAllPermissions('nutrition.restriction.manage')
  @documentNutritionCommand(
    'revokeRestrictionNutrition',
    'Revoke restriction',
    dto.restrictionIdResult,
  )
  async revokeRestriction(
    @Req() request: Request,
    @Param({ schema: dto.revokeRestrictionPath })
    path: z.output<typeof dto.revokeRestrictionPath>,
    @Body({ schema: dto.revokeRestrictionBody })
    body: z.output<typeof dto.revokeRestrictionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.restriction.manage'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.revoke_restriction(${h}::uuid, ${path.patientId}::uuid, ${path.encounterId}::uuid, ${path.restrictionId}::uuid, ${body.sourceReference}::text, ${body.contextVersion}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.restrictionIdResult, {
      restrictionId: id,
    });
  }

  @Post('patients/:patientId/encounters/:encounterId/sensitivities')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.allergy.report')
  @documentNutritionCommand(
    'reportSensitivityNutrition',
    'Report sensitivity',
    dto.sensitivityIdResult,
  )
  async reportSensitivity(
    @Req() request: Request,
    @Param({ schema: dto.reportSensitivityPath })
    path: z.output<typeof dto.reportSensitivityPath>,
    @Body({ schema: dto.reportSensitivityBody })
    body: z.output<typeof dto.reportSensitivityBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.allergy.report'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.report_sensitivity(${h}::uuid, ${path.patientId}::uuid, ${path.encounterId}::uuid, ${body.allergenId ?? null}::uuid, ${body.kind}::hospitalflow_nutrition.sensitivity_kind, ${body.source}::hospitalflow_nutrition.actor_source, ${body.sourceReference ?? null}::text, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.sensitivityIdResult, {
      sensitivityId: id,
    });
  }

  @Post(
    'patients/:patientId/encounters/:encounterId/sensitivities/:sensitivityId/decisions',
  )
  @HttpCode(200)
  @RequireAllPermissions('nutrition.allergy.verify')
  @documentNutritionCommand(
    'decideSensitivityNutrition',
    'Decide sensitivity',
    dto.evidenceIdResult,
  )
  async decideSensitivity(
    @Req() request: Request,
    @Param({ schema: dto.decideSensitivityPath })
    path: z.output<typeof dto.decideSensitivityPath>,
    @Body({ schema: dto.decideSensitivityBody })
    body: z.output<typeof dto.decideSensitivityBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.allergy.verify'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.decide_sensitivity(${h}::uuid, ${path.patientId}::uuid, ${path.encounterId}::uuid, ${path.sensitivityId}::uuid, ${body.decision}::hospitalflow_nutrition.sensitivity_status, ${body.sourceReference}::text, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.evidenceIdResult, { evidenceId: id });
  }

  @Post('patients/:patientId/encounters/:encounterId/preferences')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.preference.manage')
  @documentNutritionCommand(
    'recordPreferenceNutrition',
    'Record preference',
    dto.preferenceIdResult,
  )
  async recordPreference(
    @Req() request: Request,
    @Param({ schema: dto.recordPreferencePath })
    path: z.output<typeof dto.recordPreferencePath>,
    @Body({ schema: dto.recordPreferenceBody })
    body: z.output<typeof dto.recordPreferenceBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.preference.manage'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.record_preference(${h}::uuid, ${path.patientId}::uuid, ${path.encounterId}::uuid, ${body.mealId}::uuid, ${body.choice}::hospitalflow_nutrition.preference_kind, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.preferenceIdResult, {
      preferenceId: id,
    });
  }
}
