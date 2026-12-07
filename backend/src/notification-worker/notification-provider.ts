export interface EndpointEnrollment {
  hospitalId: string;
  membershipId: string;
  endpointReference: string;
}

export interface NotificationSubmission {
  hospitalId: string;
  jobId: string;
  attempt: number;
  endpointReference: string;
  copy: Readonly<{ title: string; body: string }>;
}

export type ProviderOutcome =
  | { kind: 'ACCEPTED'; proof: string }
  | {
      kind:
        | 'TEMPORARY_FAILURE'
        | 'PERMANENT_FAILURE'
        | 'INVALID_ENDPOINT'
        | 'UNKNOWN';
    };

export interface NotificationProvider {
  verifyEndpoint(
    enrollment: EndpointEnrollment,
    signal: AbortSignal,
  ): Promise<string | null>;
  submit(
    submission: NotificationSubmission,
    signal: AbortSignal,
  ): Promise<ProviderOutcome>;
}
