import { Hono } from 'hono';
import { requireAuth, type AuthVariables, type FetchLike } from './auth.ts';
import { bootstrap, CatalogError, getStore, listProducts, listStores } from './catalog.ts';
import { AuthServiceError, buildAuthContext, loginUser, registerUser, requestPasswordReset, updateProfile } from './auth-service.ts';

/**
 * Cloudflare Worker bindings. Values are supplied by `wrangler secret put` /
 * `wrangler.jsonc` vars. This module never returns their values to clients.
 */
export interface WorkerEnv {
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SESSION_SECRET?: string;
  PAYPAL_CLIENT_ID?: string;
  PAYPAL_CLIENT_SECRET?: string;
  PAYPAL_WEBHOOK_ID?: string;
}

export const WORKER_SERVICE_NAME = 'bazarooo-api';
export const WORKER_API_VERSION = '0.2.0';

function isSet(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

async function jsonBody(c: { req: { json: <T>() => Promise<T> } }) {
  try {
    return await c.req.json<Record<string, unknown>>();
  } catch {
    throw new AuthServiceError(400, 'Invalid JSON body');
  }
}

function authErrorResponse(c: { json: (body: unknown, status?: number) => Response }, error: unknown) {
  const failure = error instanceof AuthServiceError ? error : new AuthServiceError(503, 'Authentication service unavailable');
  return c.json({ error: failure.message }, failure.status as 400 | 401 | 403 | 404 | 409 | 429 | 503);
}

export interface WorkerDeps {
  /** Injected in tests; defaults to the platform fetch. */
  fetchImpl?: FetchLike;
}

/** Builds the Hono application. Exported so tests can call it without a server. */
export function createWorkerApp(deps: WorkerDeps = {}): Hono<{ Bindings: WorkerEnv; Variables: AuthVariables }> {
  const app = new Hono<{ Bindings: WorkerEnv; Variables: AuthVariables }>();

  app.get('/api/health', (c) => {
    const env = c.env ?? {};
    c.header('Cache-Control', 'no-store');
    return c.json({
      status: 'ok',
      service: WORKER_SERVICE_NAME,
      version: WORKER_API_VERSION,
      runtime: 'cloudflare-workers',
      time: new Date().toISOString(),
      checks: {
        supabase_url_configured: isSet(env.SUPABASE_URL),
        supabase_anon_key_configured: isSet(env.SUPABASE_ANON_KEY),
        supabase_service_key_configured: isSet(env.SUPABASE_SERVICE_ROLE_KEY),
        session_secret_configured: isSet(env.SESSION_SECRET),
        paypal_configured: isSet(env.PAYPAL_CLIENT_ID) && isSet(env.PAYPAL_CLIENT_SECRET),
      },
    });
  });

  // Authenticated identity of the caller. Role comes from the database.
  app.get('/api/me', requireAuth(deps.fetchImpl ?? fetch), (c) => {
    c.header('Cache-Control', 'no-store');
    const user = c.get('user');
    return c.json({ id: user.id, email: user.email, role: user.role, roles: user.roles });
  });

  app.get('/api/auth/me', requireAuth(deps.fetchImpl ?? fetch), async (c) => {
    try {
      const user = c.get('user');
      return c.json(await buildAuthContext(c.env ?? {}, user.id, user.email));
    } catch (error) {
      return authErrorResponse(c, error);
    }
  });

  app.post('/api/auth/register', async (c) => {
    try {
      const result = await registerUser(c.env ?? {}, await jsonBody(c));
      return c.json(result, 'requires_email_confirmation' in result ? 202 : 201);
    } catch (error) {
      return authErrorResponse(c, error);
    }
  });

  app.post('/api/auth/login', async (c) => {
    try {
      return c.json(await loginUser(c.env ?? {}, await jsonBody(c)));
    } catch (error) {
      return authErrorResponse(c, error);
    }
  });

  app.post('/api/auth/logout', (c) => c.json({ ok: true }));

  app.post('/api/auth/forgot-password', async (c) => {
    try {
      const body = await jsonBody(c);
      return c.json(await requestPasswordReset(c.env ?? {}, String(body.email || ''), body.redirect_to ? String(body.redirect_to) : undefined));
    } catch (error) {
      return authErrorResponse(c, error);
    }
  });

  app.put('/api/auth/profile', requireAuth(deps.fetchImpl ?? fetch), async (c) => {
    try {
      const user = c.get('user');
      return c.json(await updateProfile(c.env ?? {}, user.id, await jsonBody(c)));
    } catch (error) {
      return authErrorResponse(c, error);
    }
  });

  app.get('/api/products', async (c) => {
    try {
      return c.json(await listProducts(c.env ?? {}, new URL(c.req.url)));
    } catch (error) {
      const failure = error instanceof CatalogError ? error : new CatalogError();
      return c.json({ error: failure.message }, failure.status as 404 | 500 | 503);
    }
  });

  app.get('/api/stores', async (c) => {
    try {
      return c.json(await listStores(c.env ?? {}, new URL(c.req.url)));
    } catch (error) {
      const failure = error instanceof CatalogError ? error : new CatalogError();
      return c.json({ error: failure.message }, failure.status as 404 | 500 | 503);
    }
  });

  app.get('/api/stores/:value', async (c) => {
    try {
      return c.json({ store: await getStore(c.env ?? {}, c.req.param('value')) });
    } catch (error) {
      const failure = error instanceof CatalogError ? error : new CatalogError();
      return c.json({ error: failure.message }, failure.status as 404 | 500 | 503);
    }
  });

  app.get('/api/bootstrap', async (c) => {
    try {
      return c.json(await bootstrap(c.env ?? {}));
    } catch (error) {
      const failure = error instanceof CatalogError ? error : new CatalogError();
      return c.json({ error: failure.message }, failure.status as 404 | 500 | 503);
    }
  });

  // Mirrors the Express server's JSON 404 for unknown /api routes.
  app.all('/api/*', (c) => c.json({ error: 'API endpoint not found' }, 404));

  return app;
}
