import { z } from 'zod';
import { TicketStatus, TicketPriority } from '../../generated/prisma/client';

/**
 * DTOs for Ticket module
 */

// Create Ticket request schema
export const createTicketSchema = z.object({
  buildingId: z.coerce.number().int().optional().nullable(),
  areaId: z.coerce.number().int().optional().nullable(),
  deviceId: z.coerce.number().int().optional().nullable(),
  title: z.string().min(1, 'Title is required').max(255),
  description: z.string().min(1, 'Description is required'),
  priority: z.nativeEnum(TicketPriority).default(TicketPriority.MEDIUM),
  slaHours: z.number().int().positive().optional().nullable(),
  dueAt: z.string().datetime().optional().nullable(),
});

// Update Ticket request schema
export const updateTicketSchema = z.object({
  title: z.string().min(1).max(255).optional(),
  description: z.string().min(1).optional(),
  priority: z.nativeEnum(TicketPriority).optional(),
  slaHours: z.number().int().positive().optional().nullable(),
  dueAt: z.string().datetime().optional().nullable(),
});

// Assign Ticket request schema
export const assignTicketSchema = z.object({
  assignedToUserId: z.string().min(1, 'User ID is required'),
});

// Update Status request schema
export const updateStatusSchema = z.object({
  status: z.nativeEnum(TicketStatus),
});

// Create Comment request schema
export const createCommentSchema = z.object({
  body: z.string().min(1, 'Comment body is required'),
  isInternal: z.boolean().default(false),
});

// Ticket query params
export const ticketQuerySchema = z.object({
  status: z.nativeEnum(TicketStatus).optional(),
  priority: z.nativeEnum(TicketPriority).optional(),
  areaId: z.coerce.number().int().optional(),
  deviceId: z.coerce.number().int().optional(),
  buildingId: z.coerce.number().int().optional(),
  assignedToUserId: z.string().optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  page: z.string().optional(),
  pageSize: z.string().optional(),
});

export type CreateTicketInput = z.infer<typeof createTicketSchema>;
export type UpdateTicketInput = z.infer<typeof updateTicketSchema>;
export type AssignTicketInput = z.infer<typeof assignTicketSchema>;
export type UpdateStatusInput = z.infer<typeof updateStatusSchema>;
export type CreateCommentInput = z.infer<typeof createCommentSchema>;
export type TicketQueryParams = z.infer<typeof ticketQuerySchema>;