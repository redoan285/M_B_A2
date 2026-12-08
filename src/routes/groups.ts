import { Router } from 'express';
import { MessageType, MemberRole, Prisma } from '@prisma/client';
import { prisma } from '../db';
import { authenticate, requireAdmin, requireMember } from '../middleware/auth';
import { asyncHandler, HttpError } from '../utils/http';
import { createGroupSchema, groupIdParamSchema, joinGroupSchema, memberParamsSchema, newInviteCode, objectIdSchema, renameGroupSchema, transferAdminSchema } from '../utils/validation';
import { io, userRoom } from '../socket/state';

export const groupsRouter = Router();
groupsRouter.use(authenticate);

async function createSystemMessage(tx: Prisma.TransactionClient, groupId: string, senderId: string, content: string) {
  return tx.message.create({ data: { groupId, senderId, content, type: MessageType.SYSTEM }, include: { sender: { select: { id: true, name: true } } } });
}

function broadcastSystemMessage(groupId: string, message: unknown): void {
  io?.to(`group:${groupId}`).emit('message:new', message);
}

function memberView(member: { role: MemberRole; joinedAt: Date; user: { id: string; name: string; email: string; lastSeen: Date | null } }) {
  return { id: member.user.id, name: member.user.name, email: member.user.email, role: member.role, joinedAt: member.joinedAt, lastSeen: member.user.lastSeen };
}

groupsRouter.post('/', asyncHandler(async (req, res) => {
  const { name } = createGroupSchema.parse(req.body);
  const group = await prisma.group.create({
    data: {
      name,
      inviteCode: newInviteCode(),
      createdBy: req.user!.id,
      members: { create: { userId: req.user!.id, role: MemberRole.ADMIN } }
    }
  });
  res.status(201).json({ success: true, data: group });
}));

groupsRouter.get('/', asyncHandler(async (req, res) => {
  const memberships = await prisma.groupMember.findMany({ where: { userId: req.user!.id }, include: { group: { include: { _count: { select: { members: true } } } } }, orderBy: { joinedAt: 'desc' } });
  res.json({ success: true, data: memberships.map(({ group, role, joinedAt }) => ({ ...group, role, joinedAt, memberCount: group._count.members })) });
}));

groupsRouter.get('/:groupId', asyncHandler(async (req, res) => {
  const { groupId } = groupIdParamSchema.parse(req.params);
  await requireMember(groupId, req.user!.id);
  const group = await prisma.group.findUnique({ where: { id: groupId }, include: { members: { include: { user: { select: { id: true, name: true, email: true, lastSeen: true } } }, orderBy: { joinedAt: 'asc' } } } });
  if (!group) throw new HttpError(404, 'Group not found.');
  res.json({ success: true, data: { id: group.id, name: group.name, inviteCode: group.inviteCode, createdBy: group.createdBy, createdAt: group.createdAt, members: group.members.map(memberView) } });
}));

groupsRouter.post('/join', asyncHandler(async (req, res) => {
  const { inviteCode } = joinGroupSchema.parse(req.body);
  const group = await prisma.group.findUnique({ where: { inviteCode } });
  if (!group) throw new HttpError(404, 'Invalid invite code.');
  const existing = await prisma.groupMember.findUnique({ where: { groupId_userId: { groupId: group.id, userId: req.user!.id } } });
  if (existing) throw new HttpError(409, 'You are already in this group.');
  const message = await prisma.$transaction(async (tx) => {
    await tx.groupMember.create({ data: { groupId: group.id, userId: req.user!.id, role: MemberRole.MEMBER } });
    return createSystemMessage(tx, group.id, req.user!.id, `${req.user!.name} joined the group.`);
  });
  broadcastSystemMessage(group.id, message);
  res.status(201).json({ success: true, data: { group } });
}));

groupsRouter.patch('/:groupId', asyncHandler(async (req, res) => {
  const { groupId } = groupIdParamSchema.parse(req.params);
  await requireAdmin(groupId, req.user!.id);
  const { name } = renameGroupSchema.parse(req.body);
  const group = await prisma.group.update({ where: { id: groupId }, data: { name } });
  res.json({ success: true, data: group });
}));

groupsRouter.delete('/:groupId', asyncHandler(async (req, res) => {
  const { groupId } = groupIdParamSchema.parse(req.params);
  await requireAdmin(groupId, req.user!.id);
  await prisma.group.delete({ where: { id: groupId } });
  io?.in(`group:${groupId}`).socketsLeave(`group:${groupId}`);
  res.json({ success: true, data: { id: groupId, deleted: true } });
}));

groupsRouter.post('/:groupId/leave', asyncHandler(async (req, res) => {
  const { groupId } = groupIdParamSchema.parse(req.params);
  const member = await requireMember(groupId, req.user!.id);
  if (member.role === MemberRole.ADMIN) throw new HttpError(400, 'An admin must transfer the role or delete the group before leaving.');
  const message = await prisma.$transaction(async (tx) => {
    await tx.groupMember.delete({ where: { groupId_userId: { groupId, userId: req.user!.id } } });
    return createSystemMessage(tx, groupId, req.user!.id, `${req.user!.name} left the group.`);
  });
  broadcastSystemMessage(groupId, message);
  io?.to(userRoom(req.user!.id)).emit('group:membership-removed', { groupId });
  io?.in(userRoom(req.user!.id)).socketsLeave(`group:${groupId}`);
  res.json({ success: true, data: { groupId, left: true } });
}));

groupsRouter.patch('/:groupId/admin', asyncHandler(async (req, res) => {
  const { groupId } = groupIdParamSchema.parse(req.params);
  await requireAdmin(groupId, req.user!.id);
  const { userId } = transferAdminSchema.parse(req.body);
  if (userId === req.user!.id) throw new HttpError(400, 'You are already the admin.');
  await requireMember(groupId, userId);
  await prisma.$transaction([
    prisma.groupMember.update({ where: { groupId_userId: { groupId, userId: req.user!.id } }, data: { role: MemberRole.MEMBER } }),
    prisma.groupMember.update({ where: { groupId_userId: { groupId, userId } }, data: { role: MemberRole.ADMIN } })
  ]);
  res.json({ success: true, data: { groupId, adminId: userId } });
}));

groupsRouter.delete('/:groupId/members/:userId', asyncHandler(async (req, res) => {
  const { groupId, userId } = memberParamsSchema.parse(req.params);
  await requireAdmin(groupId, req.user!.id);
  if (userId === req.user!.id) throw new HttpError(400, 'Transfer the admin role before leaving.');
  const target = await requireMember(groupId, userId);
  if (target.role === MemberRole.ADMIN) throw new HttpError(400, 'The current admin cannot be removed.');
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true } });
  const message = await prisma.$transaction(async (tx) => {
    await tx.groupMember.delete({ where: { groupId_userId: { groupId, userId } } });
    return createSystemMessage(tx, groupId, req.user!.id, `${user.name} was removed from the group.`);
  });
  broadcastSystemMessage(groupId, message);
  io?.to(userRoom(userId)).emit('member:removed', { groupId, userId });
  io?.in(userRoom(userId)).socketsLeave(`group:${groupId}`);
  res.json({ success: true, data: { groupId, userId, removed: true } });
}));

groupsRouter.get('/:groupId/messages', asyncHandler(async (req, res) => {
  const { groupId } = groupIdParamSchema.parse(req.params);
  await requireMember(groupId, req.user!.id);
  const rawLimit = Number(req.query.limit ?? 20);
  const limit = Number.isFinite(rawLimit) ? Math.min(20, Math.max(1, Math.floor(rawLimit))) : 20;
  let cursor: string | undefined;
  if (req.query.cursor !== undefined) cursor = objectIdSchema.parse(req.query.cursor);
  if (cursor) {
    const cursorMessage = await prisma.message.findUnique({ where: { id: cursor }, select: { groupId: true } });
    if (!cursorMessage || cursorMessage.groupId !== groupId) throw new HttpError(400, 'Cursor must reference a message in this group.');
  }
  const messages = await prisma.message.findMany({
    where: { groupId },
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    take: limit + 1,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    include: { sender: { select: { id: true, name: true } } }
  });
  const hasMore = messages.length > limit;
  const page = messages.slice(0, limit);
  res.json({ success: true, data: { messages: page, nextCursor: hasMore ? page[page.length - 1]?.id ?? null : null, hasMore } });
}));
