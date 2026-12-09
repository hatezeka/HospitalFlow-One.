import { validateIntegrationProfile } from './integration-profile';

it('requires explicit synthetic mode with matching API and authentication origins', () => {
  const api = 'https://api.hf1.synthetic';
  const auth = 'https://synthetic-project.hf1.synthetic';
  expect(validateIntegrationProfile('synthetic', api, auth)).toMatchObject({ ok: true });
  expect(validateIntegrationProfile(undefined, api, auth)).toMatchObject({ ok: false });
  expect(validateIntegrationProfile('synthetic', api, 'https://auth.internal')).toMatchObject({ ok: false });
  expect(validateIntegrationProfile('integration', api, auth)).toMatchObject({ ok: false });
});
