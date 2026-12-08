import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { prisma } from '../db';
import { HttpError } from '../utils/http';

export interface AuthPayload { sub: string; name: string; email: string }

export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  const secret = process.env.JWT_SECRET;
  if (!secret) return next(new HttpError(500, 'Authentication is not configured.'));
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return next(new HttpError(401, 'A bearer token is required.'));
  try {
    const payload = jwt.verify(header.slice(7), secret) as jwt.JwtPayload & AuthPayload;
    if (!payload.sub) throw new Error('Token subject missing');
    req.user = { id: payload.sub, name: payload.name, email: payload.email };
    next();
  } catch {
    next(new HttpError(401, 'Invalid or expired token.'));
  }
}

export async function requireMember(groupId: string, userId: string) {
  const member = await prisma.groupMember.findUnique({ where: { groupId_userId: { groupId, userId } } });
  if (!member) throw new HttpError(403, 'You are not a member of this group.');
  return member;
}

export async function requireAdmin(groupId: string, userId: string) {
  const member = await requireMember(groupId, userId);
  if (member.role !== 'ADMIN') throw new HttpError(403, 'Only the group admin can perform this action.');
  return member;
}
