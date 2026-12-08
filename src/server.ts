import 'dotenv/config';
import { createServer } from 'node:http';
import { app } from './app';
import { prisma } from './db';
import { initializeSocketServer } from './socket/server';

const port = Number(process.env.PORT ?? 4000);
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET must be set and contain at least 32 characters.');
}

const httpServer = createServer(app);
initializeSocketServer(httpServer);
httpServer.listen(port, () => console.log(`Group chat API listening on port ${port}`));

async function shutdown(signal: string): Promise<void> {
  console.log(`${signal} received; shutting down.`);
  httpServer.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
