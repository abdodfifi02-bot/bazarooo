import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { EmployeePermission, EmployeeProfile, Profile, UserRole } from '../shared/types.ts';
import {
  hasEmployeePermission,
  hasRole,
  isAdminUser,
  isEmployeeRole,
  normalizeRole,
} from '../shared/rbac.ts';
import { addAuditLog, addEmployeeActivityLog, getDb, type SelloraDatabase } from './store.ts';

let ephemeralSecret: string | null = null;
export function getSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    return process.env.SESSION_SECRET.trim();
  }
  if (!ephemeralSecret) {
    ephemeralSecret = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralSecret;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

interface SessionPayload {
  uid: string;
  role: UserRole;
  exp: number;
}

export function signSessionToken(userId: string, role: UserRole): string {
  const payload: SessionPayload = {
    uid: userId,
    role,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as SessionPayload;
    if (!parsed.uid || !parsed.exp || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function hasClaimedAdmin(db: SelloraDatabase): boolean {
  return db.profiles.some(
    (p) =>
      isAdminUser(p) &&
      !p.is_demo &&
      db.credentials.some((c) => c.user_id === p.id)
  );
}

export function isEnvAdminPasscodeConfigured(): boolean {
  return Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
}

export function verifyAdminPasscode(input: string): boolean {
  const configured = process.env.ADMIN_PASSCODE?.trim();
  if (!configured) return false;
  const a = Buffer.from(input);
  const b = Buffer.from(configured);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface AuthedRequest extends Request {
  authUser?: Profile;
  employeeProfile?: EmployeeProfile;
  authViaCookie?: boolean;
}

function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      result[k] = decodeURIComponent(v);
    }
  }
  return result;
}

export function attachAuthUser(req: AuthedRequest, _res: Response, next: NextFunction) {
  const db = getDb();
  let token: string | null = null;
  let viaCookie = false;

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice('Bearer '.length).trim();
  } else {
    const cookies = parseCookieHeader(req.headers.cookie);
    if (cookies.bazarooo_session) {
      token = cookies.bazarooo_session;
      viaCookie = true;
    } else if (cookies.sellora_session) {
      token = cookies.sellora_session;
      viaCookie = true;
    }
  }

  if (token) {
    const payload = verifySessionToken(token);
    if (payload) {
      const user = db.profiles.find((p) => p.id === payload.uid && !p.is_suspended);
      if (user) {
        const canonical = normalizeRole(user.role);
        if (user.role !== canonical) {
          user.role = canonical;
        }
        if (hasRole(user, 'EMPLOYEE')) {
          const emp = db.employees.find((e) => e.user_id === user.id);
          if (!emp || emp.status !== 'active') {
            if (isEmployeeRole(canonical) && !isAdminUser(user)) {
              next();
              return;
            }
          } else {
            req.employeeProfile = emp;
          }
        }
        req.authUser = user;
        req.authViaCookie = viaCookie;
      }
    }
  }
  next();
}

function verifyMutationCsrfIfCookie(req: AuthedRequest, res: Response): boolean {
  if (!req.authViaCookie) return true;
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true;

  const customHeader = req.headers['x-requested-with'];
  if (customHeader === 'BAZAROOO' || customHeader === 'SELLORA') return true;

  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host) as string | undefined;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) return true;
    } catch {
      // fall through
    }
  }
  res.status(403).json({ error: 'CSRF validation failed' });
  return false;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (!verifyMutationCsrfIfCookie(req, res)) return;
  next();
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!verifyMutationCsrfIfCookie(req, res)) return;
    const allowed = roles.some((r) => hasRole(req.authUser, r));
    if (!allowed) {
      res.status(403).json({ error: 'Insufficient permissions for this action' });
      return;
    }
    next();
  };
}

export function requireSuperAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (!verifyMutationCsrfIfCookie(req, res)) return;
  if (!isAdminUser(req.authUser)) {
    res.status(403).json({ error: 'Super Admin privileges required' });
    return;
  }
  next();
}

export function requirePermission(...permissions: EmployeePermission[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!verifyMutationCsrfIfCookie(req, res)) return;
    if (!hasEmployeePermission(req.authUser, req.employeeProfile, permissions)) {
      res.status(403).json({ error: 'Missing required permission for this action' });
      return;
    }
    next();
  };
}

export function recordActorAudit(
  db: SelloraDatabase,
  req: AuthedRequest,
  action: string,
  targetType: string,
  targetId: string | null,
  details: Record<string, unknown> = {}
) {
  if (!req.authUser) return;
  addAuditLog(db, req.authUser, action, targetType, targetId, details);
  if (isEmployeeRole(req.authUser.role)) {
    addEmployeeActivityLog(db, req.employeeProfile, req.authUser, action, targetType, targetId, details);
  }
}

export function setSessionCookie(res: Response, token: string, req: Request) {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    (req.headers.origin && req.headers.origin.startsWith('https://'));

  if (isHttps) {
    res.setHeader(
      'Set-Cookie',
      `bazarooo_session=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${7 * 24 * 3600}`
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `bazarooo_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 24 * 3600}`
    );
  }
}

export function clearSessionCookie(res: Response, req: Request) {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    (req.headers.origin && req.headers.origin.startsWith('https://'));
  if (isHttps) {
    res.setHeader('Set-Cookie', [
      'bazarooo_session=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0',
      'sellora_session=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0',
    ]);
  } else {
    res.setHeader('Set-Cookie', [
      'bazarooo_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0',
      'sellora_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0',
    ]);
  }
}
