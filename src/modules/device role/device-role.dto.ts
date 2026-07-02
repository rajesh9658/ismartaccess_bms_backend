import { z } from 'zod';


export const deviceRoleDTO = z.object({
    

})

export const deviceRoleUpdateDTO = z.object({
    id: z.number().optional(),
    roleName: z.string().optional(),

    
})