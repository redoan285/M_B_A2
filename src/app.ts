import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { authRouter } from './routes/auth';
import { groupsRouter } from './routes/groups';
import { errorHandler } from './utils/http';

export const app = express();
const allowedOrigins = (process.env.CLIENT_ORIGIN ?? 'http://localhost:3000').split(',').map((origin) => origin.trim());
app.use(helmet());
app.use(cors({ origin: allowedOrigins.includes('*') ? '*' : allowedOrigins, credentials: !allowedOrigins.includes('*') }));
app.use(express.json({ limit: '32kb' }));
app.get('/health', (_req, res) => res.json({ success: true, status: 'ok' }));
app.use('/api/auth', authRouter);
app.use('/api/groups', groupsRouter);
app.use((_req, res) => res.status(404).json({ success: false, message: 'Route not found.' }));
app.use(errorHandler);
