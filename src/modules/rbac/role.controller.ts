import { Response } from 'express';
import { AuthenticatedRequest } from '../../common/middleware/authenticate';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { roleService } from './role.service';
import { createRoleSchema, updateRoleSchema, cloneRoleSchema } from './role.dto';

export class RoleController {
  static getPermissions = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const tenantId = req.query.tenantId as string | undefined;
    const permissions = await roleService.getPermissions(req.user, tenantId);
    sendSuccess(res, permissions);
  });

  static getRoles = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const tenantId = req.query.tenantId as string | undefined;
    const companyId = req.query.companyId as string | undefined;
    const roles = await roleService.getRoles(req.user, tenantId, companyId);
    sendSuccess(res, roles);
  });

  static getRoleById = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const roleId = req.params.id as string;
    const role = await roleService.getRoleById(roleId, req.user);
    sendSuccess(res, role);
  });

  static createRole = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const data = createRoleSchema.parse(req.body);
    const role = await roleService.createRole(data, req.user);
    res.status(201).json({
      success: true,
      data: role,
    });
  });

  static updateRole = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const roleId = req.params.id as string;
    const data = updateRoleSchema.parse(req.body);
    const updated = await roleService.updateRole(roleId, data, req.user);
    sendSuccess(res, updated);
  });

  static deleteRole = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const roleId = req.params.id as string;
    const result = await roleService.deleteRole(roleId, req.user);
    sendSuccess(res, result);
  });

  static cloneRole = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const roleId = req.params.id as string;
    const data = cloneRoleSchema.parse(req.body);
    const cloned = await roleService.cloneRole(roleId, data, req.user);
    res.status(201).json({
      success: true,
      data: cloned,
    });
  });
}
