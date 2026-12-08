import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../db';
import { authenticate } from '../middleware/auth';
import { asyncHandler, HttpError } from '../utils/http';
import { loginSchema, registerSchema } from '../utils/validation';

export const authRouter = Router();

authRouter.post('/register', asyncHandler(async (req, res) => {
  const input = registerSchema.parse(req.body);
  const exists = await prisma.user.findUnique({ where: { email: input.email } });
  if (exists) throw new HttpError(409, 'An account with this email already exists.');
  const password = await bcrypt.hash(input.password, 12);
  const user = await prisma.user.create({ data: { ...input, password } });
  res.status(201).json({ success: true, data: { user: { id: user.id, name: user.name, email: user.email, lastSeen: user.lastSeen, createdAt: user.createdAt } } });
}));

authRouter.post('/login', asyncHandler(async (req, res) => {
  const input = loginSchema.parse(req.body);
  const user = await prisma.user.findUnique({ where: { email: input.email } });
  const valid = user ? await bcrypt.compare(input.password, user.password) : false;
  if (!user || !valid) throw new HttpError(401, 'Email or password is incorrect.');
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw new HttpError(500, 'Authentication is not configured.');
  const token = jwt.sign({ name: user.name, email: user.email }, secret, { subject: user.id, expiresIn: '7d' });
  res.json({ success: true, data: { token, user: { id: user.id, name: user.name, email: user.email, lastSeen: user.lastSeen } } });
}));

authRouter.get('/me', authenticate, asyncHandler(async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { id: true, name: true, email: true, lastSeen: true, createdAt: true } });
  if (!user) throw new HttpError(404, 'User not found.');
  res.json({ success: true, data: user });
}));
