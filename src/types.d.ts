import type { MemberRole } from '@prisma/client';

declare global {
  namespace Express {
    interface Request {
      user?: { id: string; name: string; email: string };
    }
  }
}
export {};
