import type { NextFunction, Request, Response } from 'express';
import type { User } from '../../shared/types.js';
import type { FictionDatabase } from '../db/database.js';
import { verifySessionToken } from '../db/crypto.js';

export interface AuthenticatedRequest extends Request {
  user?: User;
}

export function parseCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  const parts = header.split(';');
  for (const part of parts) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function createAuthMiddleware(db: FictionDatabase) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    const authHeader = req.headers.authorization;
    const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const cookieToken = parseCookie(req.headers.cookie, 'fs_session');
    const token = bearer || cookieToken;

    if (token) {
      const payload = verifySessionToken(token);
      if (payload) {
        const user = db.getUserById(payload.userId);
        if (user) {
          req.user = user;
          next();
          return;
        }
      }
    }

    // Modo biblioteca pessoal local: garante persistência imediata no dispositivo/servidor
    // enquanto permite criar/trocar contas reais a qualquer momento em Configurações.
    req.user = db.getOrCreateLocalDefaultUser();
    next();
  };
}
