import { Request, Response, NextFunction } from 'express';
import { ForbiddenError } from '../errors/HttpErrors';
import { AuthenticatedRequest } from './authenticate';
import {
  SERVICE_ENDPOINT_POLICIES,
  hasExplicitScope,
  type ServiceIdentityName,
} from '../../modules/service-auth/service-access.policy';

export function requireServiceAccess(policyId: keyof typeof SERVICE_ENDPOINT_POLICIES | string) {
  const policy = SERVICE_ENDPOINT_POLICIES[policyId];
  if (!policy) {
    throw new Error(`[ServiceAuth Boot Check] Unknown service endpoint policy '${policyId}'`);
  }

  const guard = (req: Request, _res: Response, next: NextFunction): void => {
    const apiKey = (req as AuthenticatedRequest).apiKey;
    if (!apiKey || !apiKey.serviceIdentity) {
      return next();
    }

    const serviceIdentity = apiKey.serviceIdentity as ServiceIdentityName;
    if (!policy.allowedServices.includes(serviceIdentity)) {
      return next(
        new ForbiddenError(
          `Service '${serviceIdentity}' is not permitted to access this endpoint`,
          'SERVICE_IDENTITY_FORBIDDEN'
        )
      );
    }

    const missingScope = policy.requiredScopes.find(
      (scope) => !hasExplicitScope(apiKey.permissions, scope)
    );
    if (missingScope) {
      return next(
        new ForbiddenError(
          `Insufficient API key scope. Required: ${missingScope}`,
          'INSUFFICIENT_SCOPE'
        )
      );
    }

    return next();
  };

  (guard as any).servicePolicyId = policyId;
  return guard;
}
