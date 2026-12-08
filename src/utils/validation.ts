import { randomBytes } from 'node:crypto';
import { z } from 'zod';

export const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid ID.');
export const registerSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(8).max(128)
});
export const loginSchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(1).max(128)
});
export const createGroupSchema = z.object({ name: z.string().trim().min(1).max(80) });
export const joinGroupSchema = z.object({ inviteCode: z.string().trim().min(6).max(32) });
export const renameGroupSchema = z.object({ name: z.string().trim().min(1).max(80) });
export const transferAdminSchema = z.object({ userId: objectIdSchema });
export const messageSchema = z.object({ groupId: objectIdSchema, content: z.string().trim().min(1).max(1000) });
export const editMessageSchema = z.object({ groupId: objectIdSchema, messageId: objectIdSchema, content: z.string().trim().min(1).max(1000) });
export const deleteMessageSchema = z.object({ groupId: objectIdSchema, messageId: objectIdSchema });
export const readMessageSchema = z.object({ messageId: objectIdSchema });
export const groupIdParamSchema = z.object({ groupId: objectIdSchema });
export const memberParamsSchema = z.object({ groupId: objectIdSchema, userId: objectIdSchema });

export function newInviteCode(): string {
  return randomBytes(9).toString('base64url');
}
