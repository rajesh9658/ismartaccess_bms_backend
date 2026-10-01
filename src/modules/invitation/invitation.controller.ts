import { Request, Response } from 'express';
import { InvitationService } from './invitation.service';
import {
  createInvitationSchema,
  acceptInvitationSchema,
  invitationQuerySchema,
} from './invitation.dto';
import { AuthenticatedRequest } from '../../common/middleware/authenticate';
import { sendSuccess } from '../../common/utils/response';

const invitationService = new InvitationService();

export class InvitationController {
  /**
   * POST /api/v1/invitations
   * Create and email an account invitation
   */
  static create = async (req: AuthenticatedRequest, res: Response) => {
    const validated = createInvitationSchema.parse(req.body);
    const result = await invitationService.createInvitation(req.user, validated);

    res.status(201);
    sendSuccess(res, result, undefined, 'Invitation sent successfully');
  };

  /**
   * GET /api/v1/invitations
   * List pending invitations scoped to the caller's tenant
   */
  static getAll = async (req: AuthenticatedRequest, res: Response) => {
    const query = invitationQuerySchema.safeParse(req.query);
    const result = await invitationService.getInvitations(
      req.user,
      query.success ? query.data : undefined
    );

    sendSuccess(res, result);
  };

  /**
   * DELETE /api/v1/invitations/:id
   * Revoke a pending invitation with tenant authorization check
   */
  static delete = async (req: AuthenticatedRequest, res: Response) => {
    const id = String(req.params.id);
    await invitationService.revokeInvitation(req.user, id);

    sendSuccess(res, { message: 'Invitation revoked successfully' });
  };

  /**
   * GET /api/v1/invitations/:token
   * Public: Retrieve invitation metadata by token
   */
  static getByToken = async (req: Request, res: Response) => {
    const token = String(req.params.token);
    const result = await invitationService.getInvitationByToken(token);

    sendSuccess(res, result);
  };

  /**
   * POST /api/v1/invitations/:token/accept
   * Public: Accept invitation, validate password strength, activate account, and issue JWT
   */
  static accept = async (req: Request, res: Response) => {
    const token = String(req.params.token);
    const validated = acceptInvitationSchema.parse(req.body);
    const result = await invitationService.acceptInvitation(token, validated);

    sendSuccess(res, result, undefined, 'Invitation accepted successfully');
  };

  /**
   * POST /api/v1/invitations/:token/decline
   * Public: Decline invitation
   */
  static decline = async (req: Request, res: Response) => {
    const token = String(req.params.token);
    await invitationService.declineInvitation(token);

    sendSuccess(res, { message: 'Invitation declined successfully' });
  };
}
