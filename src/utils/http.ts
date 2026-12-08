import type { NextFunction, Request, RequestHandler, Response } from 'express';

export class HttpError extends Error {
  constructor(public statusCode: number, message: string) {
    super(message);
    this.name = 'HttpError';
  }
}

export function asyncHandler(fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler {
  return (req, res, next) => { void fn(req, res, next).catch(next); };
}

export function errorHandler(error: unknown, _req: Request, res: Response, _next: NextFunction): void {
  const parserError = error as { status?: number; statusCode?: number; type?: string };
  if (parserError?.status === 400 || parserError?.statusCode === 400 || parserError?.type === 'entity.parse.failed') {
    res.status(400).json({ success: false, message: 'Malformed JSON request body.' });
    return;
  }
  if (error instanceof HttpError) {
    res.status(error.statusCode).json({ success: false, message: error.message });
    return;
  }
  const known = error as { code?: string; name?: string };
  if (known?.code === 'P2002') {
    res.status(409).json({ success: false, message: 'A record with this value already exists.' });
    return;
  }
  if (known?.code === 'P2025') {
    res.status(404).json({ success: false, message: 'The requested record was not found.' });
    return;
  }
  if (known?.name === 'ZodError') {
    res.status(400).json({ success: false, message: 'Invalid request data.' });
    return;
  }
  console.error(error);
  res.status(500).json({ success: false, message: 'Internal server error.' });
}
