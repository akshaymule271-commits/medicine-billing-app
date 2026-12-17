import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { db } from './db.ts';

const EPHEMERAL_JWT_SECRET = crypto.randomBytes(32).toString('hex');

function getJwtSecret(): string {
  const configured = process.env['JWT_SECRET']?.trim();
  return configured && configured.length >= 16 ? configured : EPHEMERAL_JWT_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(hashHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export interface JwtUserPayload {
  userId: number;
  email: string;
  roleId: number;
  roleName: string;
}

export function signAuthToken(payload: JwtUserPayload): string {
  return jwt.sign(payload, getJwtSecret(), { expiresIn: '12h' });
}

export function verifyAuthToken(token: string): JwtUserPayload {
  return jwt.verify(token, getJwtSecret()) as JwtUserPayload;
}

export interface PermissionRow {
  module: string;
  can_view: number;
  can_create: number;
  can_edit: number;
  can_delete: number;
}

export interface AuthUserContext {
  id: number;
  fullName: string;
  email: string;
  phone: string | null;
  roleId: number;
  roleName: string;
  permissions: Record<string, { view: boolean; create: boolean; edit: boolean; delete: boolean }>;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUserContext;
}

export function loadUserContext(userId: number): AuthUserContext | null {
  const user = db.prepare(`
    SELECT u.id, u.full_name, u.email, u.phone, u.role_id, u.is_active, r.name AS role_name
    FROM users u
    JOIN roles r ON r.id = u.role_id
    WHERE u.id = ?
  `).get(userId) as {
    id: number;
    full_name: string;
    email: string;
    phone: string | null;
    role_id: number;
    is_active: number;
    role_name: string;
  } | undefined;

  if (!user || !user.is_active) return null;

  const permRows = db.prepare(
    'SELECT module, can_view, can_create, can_edit, can_delete FROM permissions WHERE role_id = ?'
  ).all(user.role_id) as unknown as PermissionRow[];

  const permissions: AuthUserContext['permissions'] = {};
  for (const p of permRows) {
    permissions[p.module] = {
      view: Boolean(p.can_view),
      create: Boolean(p.can_create),
      edit: Boolean(p.can_edit),
      delete: Boolean(p.can_delete),
    };
  }

  return {
    id: user.id,
    fullName: user.full_name,
    email: user.email,
    phone: user.phone,
    roleId: user.role_id,
    roleName: user.role_name,
    permissions,
  };
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication token missing' });
    return;
  }

  try {
    const decoded = verifyAuthToken(token);
    const ctx = loadUserContext(decoded.userId);
    if (!ctx) {
      res.status(401).json({ error: 'User account is inactive or no longer exists' });
      return;
    }
    req.authUser = ctx;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired session token' });
  }
}

export function requirePermission(module: string, action: 'view' | 'create' | 'edit' | 'delete') {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const user = req.authUser;
    if (!user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (user.roleName === 'ADMIN') {
      next();
      return;
    }
    const perm = user.permissions[module];
    if (!perm || !perm[action]) {
      res.status(403).json({ error: `Access denied: ${action} permission required on ${module}` });
      return;
    }
    next();
  };
}

export function requireRoles(roles: string[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const user = req.authUser;
    if (!user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!roles.includes(user.roleName)) {
      res.status(403).json({ error: `Access denied: requires ${roles.join(' or ')} role` });
      return;
    }
    next();
  };
}

// Sliding-window rate limiter per IP + route bucket
const rateBuckets = new Map<string, number[]>();

export function rateLimit(bucket: string, windowMs: number, maxRequests: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${bucket}:${ip}`;
    const now = Date.now();
    const hits = (rateBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (hits.length >= maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }
    hits.push(now);
    rateBuckets.set(key, hits);
    next();
  };
}

export function writeAuditLog(
  req: AuthenticatedRequest | null,
  action: string,
  entityType: string,
  entityId: number | null,
  details: string
): void {
  const userId = req?.authUser?.id ?? null;
  const userName = req?.authUser?.fullName ?? 'System';
  const ip = req?.ip || req?.socket?.remoteAddress || null;
  db.prepare(`
    INSERT INTO audit_logs (user_id, user_name, action, entity_type, entity_id, details, ip_address)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(userId, userName, action, entityType, entityId, details, ip);
}
