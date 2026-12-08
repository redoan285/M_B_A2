import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import jwt from 'jsonwebtoken';
import { prisma } from '../db';
import { setSocketServer, userRoom, type Ack } from './state';
import { messageSchema, editMessageSchema, deleteMessageSchema, readMessageSchema, objectIdSchema } from '../utils/validation';

type Identity = { id: string; name: string };
type ClientSocket = Socket & { data: { user: Identity } };
const groupRoom = (groupId: string) => `group:${groupId}`;
const onlineSockets = new Map<string, Set<string>>();
const presenceGeneration = new Map<string, number>();

function nextPresenceGeneration(userId: string): number {
  const generation = (presenceGeneration.get(userId) ?? 0) + 1;
  presenceGeneration.set(userId, generation);
  return generation;
}

function ackError(ack: unknown, message: string): void {
  if (typeof ack === 'function') (ack as Ack)({ success: false, message });
}
function ackSuccess(ack: unknown, data?: unknown): void {
  if (typeof ack === 'function') (ack as Ack)({ success: true, ...(data === undefined ? {} : { data }) });
}

export function initializeSocketServer(httpServer: HttpServer): Server {
  const origins = (process.env.CLIENT_ORIGIN ?? 'http://localhost:3000').split(',').map((item) => item.trim());
  const server = new Server(httpServer, { cors: { origin: origins.includes('*') ? '*' : origins, credentials: !origins.includes('*') } });
  setSocketServer(server);
  server.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    const secret = process.env.JWT_SECRET;
    if (typeof token !== 'string' || !secret) return next(new Error('Authentication required.'));
    try {
      const payload = jwt.verify(token, secret) as jwt.JwtPayload & { name?: string };
      if (!payload.sub) return next(new Error('Invalid token.'));
      socket.data.user = { id: payload.sub, name: payload.name ?? 'User' };
      next();
    } catch { next(new Error('Invalid or expired token.')); }
  });

  server.on('connection', (rawSocket) => {
    const socket = rawSocket as ClientSocket;
    const user = socket.data.user;
    const wasOnline = (onlineSockets.get(user.id)?.size ?? 0) > 0;
    const sockets = onlineSockets.get(user.id) ?? new Set<string>();
    sockets.add(socket.id);
    onlineSockets.set(user.id, sockets);
    const generation = nextPresenceGeneration(user.id);
    void (async () => {
      const memberships = await prisma.groupMember.findMany({ where: { userId: user.id }, select: { groupId: true } });
      await socket.join(userRoom(user.id));
      for (const { groupId } of memberships) await socket.join(groupRoom(groupId));
      if (!socket.connected || presenceGeneration.get(user.id) !== generation) return;
      const groupIds = memberships.map(({ groupId }) => groupId);
      if (groupIds.length) {
        const groupMembers = await prisma.groupMember.findMany({ where: { groupId: { in: groupIds } }, select: { groupId: true, userId: true } });
        for (const member of groupMembers) {
          if (onlineSockets.has(member.userId)) {
            server.to(socket.id).emit('presence:update', { userId: member.userId, isOnline: true, lastSeen: null });
          }
        }
      }
      if (!wasOnline) {
        await prisma.user.update({ where: { id: user.id }, data: { lastSeen: null } });
        if (!socket.connected || presenceGeneration.get(user.id) !== generation) return;
        for (const { groupId } of memberships) {
          server.to(groupRoom(groupId)).emit('presence:update', { userId: user.id, isOnline: true, lastSeen: null });
        }
      }
    })().catch((error) => { console.error('Socket initialization failed:', error); socket.disconnect(true); });

    socket.on('group:join', async (groupId: unknown, ack?: Ack) => {
      try {
        const validId = objectIdSchema.parse(groupId);
        const member = await prisma.groupMember.findUnique({ where: { groupId_userId: { groupId: validId, userId: user.id } } });
        if (!member) return ackError(ack, 'You are not a member of this group.');
        await socket.join(groupRoom(validId));
        const groupMembers = await prisma.groupMember.findMany({ where: { groupId: validId }, select: { userId: true } });
        for (const groupMember of groupMembers) {
          if (onlineSockets.has(groupMember.userId)) {
            server.to(socket.id).emit('presence:update', { userId: groupMember.userId, isOnline: true, lastSeen: null });
          }
        }
        socket.to(groupRoom(validId)).emit('presence:update', { userId: user.id, isOnline: true, lastSeen: null });
        ackSuccess(ack, { groupId: validId });
      } catch { ackError(ack, 'Invalid group ID.'); }
    });

    socket.on('group:leave', async (groupId: unknown, ack?: Ack) => {
      try {
        const validId = objectIdSchema.parse(groupId);
        const member = await prisma.groupMember.findUnique({ where: { groupId_userId: { groupId: validId, userId: user.id } } });
        if (!member) return ackError(ack, 'You are not a member of this group.');
        await socket.leave(groupRoom(validId));
        ackSuccess(ack, { groupId: validId });
      } catch { ackError(ack, 'Invalid group ID.'); }
    });

    socket.on('message:send', async (payload: unknown, ack?: Ack) => {
      try {
        const input = messageSchema.parse(payload);
        const member = await prisma.groupMember.findUnique({ where: { groupId_userId: { groupId: input.groupId, userId: user.id } } });
        if (!member) return ackError(ack, 'You are not a member of this group.');
        const message = await prisma.message.create({ data: { groupId: input.groupId, senderId: user.id, content: input.content, type: 'TEXT' }, include: { sender: { select: { id: true, name: true } } } });
        server.to(groupRoom(input.groupId)).emit('message:new', message);
        ackSuccess(ack, message);
      } catch (error) {
        ackError(ack, error instanceof Error && error.name === 'ZodError' ? 'Invalid message payload. Content must be 1–1000 characters.' : 'Unable to send message.');
      }
    });

    const handleTyping = async (groupId: unknown, isTyping: boolean, ack?: Ack) => {
      try {
        const validId = objectIdSchema.parse(groupId);
        const member = await prisma.groupMember.findUnique({ where: { groupId_userId: { groupId: validId, userId: user.id } } });
        if (!member) return ackError(ack, 'You are not a member of this group.');
        socket.to(groupRoom(validId)).emit('typing:update', { groupId: validId, userId: user.id, isTyping });
        ackSuccess(ack);
      } catch { ackError(ack, 'Invalid group ID.'); }
    };
    socket.on('typing:start', (id: unknown, ack?: Ack) => void handleTyping(id, true, ack));
    socket.on('typing:stop', (id: unknown, ack?: Ack) => void handleTyping(id, false, ack));

    socket.on('message:edit', async (payload: unknown, ack?: Ack) => {
      try {
        const input = editMessageSchema.parse(payload);
        const member = await prisma.groupMember.findUnique({ where: { groupId_userId: { groupId: input.groupId, userId: user.id } } });
        if (!member) return ackError(ack, 'You are not a member of this group.');
        const message = await prisma.message.findUnique({ where: { id: input.messageId } });
        if (!message || message.groupId !== input.groupId) return ackError(ack, 'Message not found in this group.');
        if (message.senderId !== user.id) return ackError(ack, 'You can only edit your own messages.');
        const updated = await prisma.message.update({
          where: { id: input.messageId },
          data: { content: input.content, editedAt: new Date() },
          include: { sender: { select: { id: true, name: true } } }
        });
        server.to(groupRoom(input.groupId)).emit('message:edited', { messageId: input.messageId, groupId: input.groupId, content: input.content, editedAt: updated.editedAt, senderId: user.id });
        ackSuccess(ack, updated);
      } catch (error) {
        ackError(ack, error instanceof Error && error.name === 'ZodError' ? 'Invalid edit payload.' : 'Unable to edit message.');
      }
    });

    socket.on('message:delete', async (payload: unknown, ack?: Ack) => {
      try {
        const input = deleteMessageSchema.parse(payload);
        const member = await prisma.groupMember.findUnique({ where: { groupId_userId: { groupId: input.groupId, userId: user.id } } });
        if (!member) return ackError(ack, 'You are not a member of this group.');
        const message = await prisma.message.findUnique({ where: { id: input.messageId } });
        if (!message || message.groupId !== input.groupId) return ackError(ack, 'Message not found in this group.');
        if (message.senderId !== user.id) return ackError(ack, 'You can only delete your own messages.');
        await prisma.message.delete({ where: { id: input.messageId } });
        server.to(groupRoom(input.groupId)).emit('message:deleted', { messageId: input.messageId, groupId: input.groupId, senderId: user.id });
        ackSuccess(ack, { messageId: input.messageId, deleted: true });
      } catch (error) {
        ackError(ack, error instanceof Error && error.name === 'ZodError' ? 'Invalid delete payload.' : 'Unable to delete message.');
      }
    });

    socket.on('message:read', async (payload: unknown, ack?: Ack) => {
      try {
        const input = readMessageSchema.parse(payload);
        const message = await prisma.message.findUnique({ where: { id: input.messageId }, select: { groupId: true } });
        if (!message) return ackError(ack, 'Message not found.');
        const member = await prisma.groupMember.findUnique({ where: { groupId_userId: { groupId: message.groupId, userId: user.id } } });
        if (!member) return ackError(ack, 'You are not a member of this group.');
        await prisma.readReceipt.upsert({
          where: { messageId_userId: { messageId: input.messageId, userId: user.id } },
          update: { readAt: new Date() },
          create: { messageId: input.messageId, userId: user.id }
        });
        server.to(groupRoom(message.groupId)).emit('read:update', { messageId: input.messageId, userId: user.id, groupId: message.groupId });
        ackSuccess(ack, { messageId: input.messageId, read: true });
      } catch (error) {
        ackError(ack, error instanceof Error && error.name === 'ZodError' ? 'Invalid read payload.' : 'Unable to mark as read.');
      }
    });

    socket.on('disconnect', () => {
      const current = onlineSockets.get(user.id);
      current?.delete(socket.id);
      if (current?.size) return;
      onlineSockets.delete(user.id);
      const generation = nextPresenceGeneration(user.id);
      setTimeout(() => {
        if (onlineSockets.has(user.id) || presenceGeneration.get(user.id) !== generation) return;
        void (async () => {
        const lastSeen = new Date();
        await prisma.user.update({ where: { id: user.id }, data: { lastSeen } });
        if (onlineSockets.has(user.id) || presenceGeneration.get(user.id) !== generation) {
          if (onlineSockets.has(user.id)) {
          await prisma.user.update({ where: { id: user.id }, data: { lastSeen: null } });
          }
          return;
        }
        const memberships = await prisma.groupMember.findMany({ where: { userId: user.id }, select: { groupId: true } });
        if (onlineSockets.has(user.id) || presenceGeneration.get(user.id) !== generation) return;
        for (const { groupId } of memberships) server.to(groupRoom(groupId)).emit('presence:update', { userId: user.id, isOnline: false, lastSeen });
        })().catch((error) => console.error('Presence update failed:', error));
      }, 25);
    });
  });
  return server;
}
