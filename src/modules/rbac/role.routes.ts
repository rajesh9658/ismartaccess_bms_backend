import { Router } from 'express';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission, requireAnyPermission } from '../../common/middleware/requirePermission';
import { RoleController } from './role.controller';

// /api/v1/roles routes
export const roleRoutes = Router();
roleRoutes.use(authenticate);

roleRoutes.get('/', requireAnyPermission(['user:write', 'role:manage']), RoleController.getRoles);
roleRoutes.post('/', requirePermission('role:manage'), RoleController.createRole);
roleRoutes.get('/:id', requireAnyPermission(['user:write', 'role:manage']), RoleController.getRoleById);
roleRoutes.patch('/:id', requirePermission('role:manage'), RoleController.updateRole);
roleRoutes.delete('/:id', requirePermission('role:manage'), RoleController.deleteRole);
roleRoutes.post('/:id/clone', requirePermission('role:manage'), RoleController.cloneRole);

// /api/v1/permissions routes
export const permissionRoutes = Router();
permissionRoutes.use(authenticate);

permissionRoutes.get('/', requireAnyPermission(['user:write', 'role:manage']), RoleController.getPermissions);
