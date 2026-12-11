import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { store } from '../store';
import { Role } from '../types';

const JWT_SECRET = process.env.JWT_SECRET || 'dev-only-jwt-secret-change-in-production-32chars';
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'dev-only-refresh-secret-change-in-production';

export interface AuthUser {
  userId: string;
  tenantId: string;
  email: string;
  role: Role;
  fullName: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      correlationId?: string;
    }
  }
}

export function signAccessToken(user: AuthUser): string {
  return jwt.sign(user, JWT_SECRET, { expiresIn: '2h' });
}

export function signRefreshToken(user: AuthUser): string {
  return jwt.sign({ userId: user.userId, email: user.email }, JWT_REFRESH_SECRET, { expiresIn: '7d' });
}

export function verifyRefreshToken(token: string): { userId: string; email: string } {
  if (store.revokedRefreshTokens.has(token)) {
    throw new Error('Refresh token has been revoked');
  }
  return jwt.verify(token, JWT_REFRESH_SECRET) as { userId: string; email: string };
}

export function authenticate(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required', correlationId: req.correlationId });
    return;
  }
  const token = header.slice(7);
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as AuthUser;
    req.user = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token', correlationId: req.correlationId });
  }
}

export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required', correlationId: req.correlationId });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({
        error: `Forbidden: role '${req.user.role}' lacks permission for this operation`,
        correlationId: req.correlationId,
      });
      return;
    }
    next();
  };
}
