import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { unauthorized } from './errorHandler.js';

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next(unauthorized('Login zaroori hai.', 'NO_TOKEN'));
  try {
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET);
    // businessId comes ONLY from the signed token, never from client input.
    req.auth = { userId: payload.sub, businessId: payload.bid };
    next();
  } catch (e) {
    next(unauthorized(e.name === 'TokenExpiredError' ? 'Session expire ho gaya. Dobara login karein.' : 'Invalid token.', e.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN'));
  }
}

export const ctxOf = (req, source = 'MANUAL') => ({
  businessId: req.auth.businessId,
  userId: req.auth.userId,
  source,
});
