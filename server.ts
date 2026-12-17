import 'dotenv/config';
import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { setSessionCookie, signSessionToken } from './src/server/auth.ts';
import {
  exchangeGoogleCodeForIdentity,
  getGoogleAuthConfigStatus,
  verifyOAuthState,
} from './src/server/googleAuth.ts';
import { createApiRouter } from './src/server/routes.ts';
import {
  addNotification,
  BANK_LOGOS_DIR,
  getDb,
  LISTING_MEDIA_DIR,
  PRODUCT_IMAGES_DIR,
  PRODUCT_VIDEOS_DIR,
  runSubscriptionExpirationSweep,
  saveDb,
  STORE_ASSETS_DIR,
  STORE_COVER_IMAGES_DIR,
  STORE_PROFILE_IMAGES_DIR,
  STORE_STORIES_DIR,
} from './src/server/store.ts';
import { parseAdminAllowlist, resolveGoogleIdentityAction } from './src/shared/authRules.ts';
import {
  attributeSellerToAffiliate,
  normalizeReferralCode,
  resolveAffiliateByReferralCode,
} from './src/shared/affiliateRules.ts';
import {
  calculateDiscountedPrice,
  formatMoney,
  isProductPubliclyAvailable,
  isStoreSubscriptionActive,
  resolveStoreSlugLookup,
} from './src/shared/rules.ts';

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeJsonLd(obj: unknown): string {
  return JSON.stringify(obj).replace(/</g, '\\u003c');
}

interface DynamicMeta {
  title: string;
  description: string;
  image: string;
  url: string;
  ogType: string;
  jsonLd?: unknown;
}

function resolveDynamicMeta(req: express.Request): DynamicMeta {
  const db = getDb();
  const baseUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
  const reqPath = (req.originalUrl || req.url || req.path || '/').split('?')[0];
  const defaultImg = `${baseUrl}/src/assets/images/hero_sellora_morocco_1795556957861.jpg`;

  const productMatch = reqPath.match(/^\/product\/([^/]+)$/);
  const storeMatch = reqPath.match(/^\/store\/([^/]+)$/);
  const videoMatch = reqPath.match(/^\/video\/([^/]+)$/);

  const productId = productMatch?.[1] || (typeof req.query.product === 'string' ? req.query.product : '');
  const storeKey = storeMatch?.[1] || (typeof req.query.store === 'string' ? req.query.store : '');
  const videoId = videoMatch?.[1] || (typeof req.query.video === 'string' ? req.query.video : '');

  if (productId) {
    const product = db.products.find((p) => p.id === productId && p.is_active);
    if (product) {
      const store = db.stores.find((s) => s.id === product.store_id);
      if (store && isStoreSubscriptionActive(store, db.subscriptions)) {
        const cur = product.currency_code || store?.currency_code || db.platform_settings.default_currency || 'MAD';
        const finalPrice = calculateDiscountedPrice(product.price_mad, product.discount_percent);
        const priceStr = formatMoney(finalPrice, cur, db.currencies, 'en');
        const img = product.images[0]?.startsWith('http')
          ? product.images[0]
          : `${baseUrl}${product.images[0] || '/src/assets/images/hero_sellora_morocco_1795556957861.jpg'}`;
        const canonical = `${baseUrl}/product/${encodeURIComponent(product.id)}`;
        return {
          title: `${product.title_en || product.title_ar} — ${priceStr} | BAZAROOO`,
          description: (product.description_en || product.description_ar || 'Explore products from stores worldwide on BAZAROOO.').slice(0, 180),
          image: img,
          url: canonical,
          ogType: 'product',
          jsonLd: {
            '@context': 'https://schema.org',
            '@type': 'Product',
            name: product.title_en || product.title_ar,
            description: product.description_en || product.description_ar,
            image: img,
            url: canonical,
            offers: {
              '@type': 'Offer',
              price: finalPrice,
              priceCurrency: cur,
              availability: product.stock > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
            },
          },
        };
      }
    }
  }

  if (storeKey) {
    const activeStores = db.stores.filter((s) => isStoreSubscriptionActive(s, db.subscriptions));
    const { store } = resolveStoreSlugLookup(activeStores, storeKey);
    if (store) {
      const imgPath = store.banner_url || store.logo_url || '/src/assets/images/hero_sellora_morocco_1795556957861.jpg';
      const img = imgPath.startsWith('http') ? imgPath : `${baseUrl}${imgPath}`;
      const canonical = `${baseUrl}/store/${encodeURIComponent(store.slug)}`;
      const location = [store.city, store.country_code].filter(Boolean).join(', ');
      return {
        title: `${store.name} (@${store.username}) — BAZAROOO`,
        description: `${store.description || 'Discover stores around the world on BAZAROOO.'}${location ? ` (${location})` : ''}`.slice(0, 180),
        image: img,
        url: canonical,
        ogType: 'profile',
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'Store',
          name: store.name,
          description: store.description,
          image: img,
          url: canonical,
        },
      };
    }
  }

  if (videoId) {
    const video = db.product_videos.find((v) => v.id === videoId && v.is_active);
    if (video) {
      const store = db.stores.find((s) => s.id === video.store_id);
      const imgPath = video.poster_url || '/src/assets/images/hero_sellora_morocco_1795556957861.jpg';
      const img = imgPath.startsWith('http') ? imgPath : `${baseUrl}${imgPath}`;
      const canonical = `${baseUrl}/video/${encodeURIComponent(video.id)}`;
      return {
        title: `${video.title_en || video.title_ar} — ${store?.name || 'BAZAROOO Video'}`,
        description: `Watch product video showcase from ${store?.name || 'BAZAROOO'} on BAZAROOO Discover.`,
        image: img,
        url: canonical,
        ogType: 'video.other',
      };
    }
  }

  return {
    title: 'BAZAROOO — اكتشف. أنشئ. بع. | Discover. Create. Sell.',
    description: 'Discover stores around the world, explore products from different countries, and connect with sellers worldwide on BAZAROOO.',
    image: defaultImg,
    url: `${baseUrl}${req.originalUrl || '/'}`,
    ogType: 'website',
  };
}

function injectOpenGraphTags(html: string, meta: DynamicMeta): string {
  const safeTitle = escapeHtml(meta.title);
  const safeDesc = escapeHtml(meta.description);
  const safeImage = escapeHtml(meta.image);
  const safeUrl = escapeHtml(meta.url);
  const safeType = escapeHtml(meta.ogType);

  let out = html
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`)
    .replace(
      /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="description" content="${safeDesc}" />`
    )
    .replace(
      /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:title" content="${safeTitle}" />`
    )
    .replace(
      /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:description" content="${safeDesc}" />`
    )
    .replace(
      /<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:type" content="${safeType}" />`
    );

  const extraTags = [
    `<meta property="og:url" content="${safeUrl}" />`,
    `<meta property="og:image" content="${safeImage}" />`,
    `<meta name="twitter:title" content="${safeTitle}" />`,
    `<meta name="twitter:description" content="${safeDesc}" />`,
    `<meta name="twitter:image" content="${safeImage}" />`,
    `<link rel="canonical" href="${safeUrl}" />`,
    meta.jsonLd ? `<script type="application/ld+json">${escapeJsonLd(meta.jsonLd)}</script>` : '',
  ]
    .filter(Boolean)
    .join('\n    ');

  return out.replace('</head>', `    ${extraTags}\n  </head>`);
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // Initialize persistent store lazily and schedule subscription expiration sweeps
  const bootDb = getDb();
  if (runSubscriptionExpirationSweep(bootDb) > 0) {
    saveDb(bootDb);
  }
  setInterval(() => {
    const current = getDb();
    if (runSubscriptionExpirationSweep(current) > 0) {
      saveDb(current);
    }
  }, 60_000).unref();

  // Serve only public uploaded assets (payment-proofs is strictly excluded and served only via authorized API)
  app.use('/uploads/product-images', express.static(PRODUCT_IMAGES_DIR));
  app.use('/uploads/product-videos', express.static(PRODUCT_VIDEOS_DIR));
  app.use('/uploads/bank-logos', express.static(BANK_LOGOS_DIR));
  app.use('/uploads/store-assets', express.static(STORE_ASSETS_DIR));
  app.use('/uploads/store-profile-images', express.static(STORE_PROFILE_IMAGES_DIR));
  app.use('/uploads/store-cover-images', express.static(STORE_COVER_IMAGES_DIR));
  app.use('/uploads/store-stories', express.static(STORE_STORIES_DIR));
  app.use('/uploads/listing-media', express.static(LISTING_MEDIA_DIR));

  app.get('/robots.txt', (req, res) => {
    const baseUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
    res.type('text/plain').send(
      `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /uploads/payment-proofs/\nSitemap: ${baseUrl}/sitemap.xml\n`
    );
  });

  app.get('/sitemap.xml', (req, res) => {
    const db = getDb();
    const baseUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
    const storeMap = new Map(db.stores.map((s) => [s.id, s]));
    const sections = db.platform_settings.enabled_sections || { market: true, immobilier: true, auto: true, business: false };
    const urls: Array<{ loc: string; changefreq: string; priority: string }> = [
      { loc: `${baseUrl}/`, changefreq: 'hourly', priority: '1.0' },
      ...(sections.market !== false ? [{ loc: `${baseUrl}/marketplace`, changefreq: 'hourly', priority: '0.9' }] : []),
      ...(sections.immobilier !== false ? [{ loc: `${baseUrl}/immobilier`, changefreq: 'daily', priority: '0.9' }] : []),
      ...(sections.auto !== false ? [{ loc: `${baseUrl}/auto`, changefreq: 'daily', priority: '0.9' }] : []),
      { loc: `${baseUrl}/stores`, changefreq: 'daily', priority: '0.9' },
      { loc: `${baseUrl}/plans`, changefreq: 'weekly', priority: '0.7' },
    ];
    for (const s of db.stores) {
      if (isStoreSubscriptionActive(s, db.subscriptions) && !s.is_demo) {
        urls.push({ loc: `${baseUrl}/store/${encodeURIComponent(s.slug)}`, changefreq: 'daily', priority: '0.8' });
      }
    }
    for (const p of db.products) {
      const store = storeMap.get(p.store_id);
      if (
        store &&
        isStoreSubscriptionActive(store, db.subscriptions) &&
        isProductPubliclyAvailable(p) &&
        !p.is_demo
      ) {
        urls.push({ loc: `${baseUrl}/product/${encodeURIComponent(p.id)}`, changefreq: 'daily', priority: '0.7' });
      }
    }
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/xmlns/sitemap/0.9">\n${urls
      .map(
        (u) =>
          `  <url><loc>${escapeHtml(u.loc)}</loc><changefreq>${u.changefreq}</changefreq><priority>${u.priority}</priority></url>`
      )
      .join('\n')}\n</urlset>`;
    res.type('application/xml').send(xml);
  });

  app.use('/api', createApiRouter());

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  app.use('/api', (err: any, _req: any, res: any, next: any) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
      res.status(400).json({ error: 'Malformed JSON request body' });
      return;
    }
    if (err?.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ error: 'Uploaded file exceeds maximum allowed size' });
      return;
    }
    if (err?.name === 'MulterError') {
      res.status(400).json({ error: err.message || 'Invalid multipart upload' });
      return;
    }
    const status = Number.isInteger(err?.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
    res.status(status).json({ error: err?.message || 'Internal server error' });
  });

  const renderOAuthResultHtml = (payload: Record<string, unknown>) => {
    const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
    return `<!doctype html>
<html lang="ar" dir="rtl">
<head><meta charset="utf-8"><title>BAZAROOO Google Sign-In</title></head>
<body style="font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#FAFAFA;color:#111111;text-align:center;padding:24px;">
  <div>
    <p style="font-weight:700;font-size:16px;">جاري إكمال تسجيل الدخول عبر Google...</p>
    <p style="font-size:12px;color:#666;">Completing BAZAROOO authentication...</p>
  </div>
  <script>
    (function() {
      var payload = ${safeJson};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, window.location.origin);
          setTimeout(function() { window.close(); }, 150);
          return;
        }
      } catch (e) {}
      if (payload && payload.type === 'BAZAROOO_GOOGLE_AUTH_SUCCESS') {
        window.location.replace('/');
      } else {
        window.location.replace('/auth');
      }
    })();
  </script>
</body>
</html>`;
  };

  // Real Google / Supabase OAuth callback endpoint (must stay mounted BEFORE Vite catch-all)
  app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
    const oauthErr = typeof req.query.error_description === 'string'
      ? req.query.error_description
      : typeof req.query.error === 'string'
        ? req.query.error
        : '';
    if (oauthErr) {
      res.status(200).type('text/html').send(
        renderOAuthResultHtml({
          type: 'BAZAROOO_GOOGLE_AUTH_ERROR',
          error: oauthErr,
        })
      );
      return;
    }

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const stateRaw = typeof req.query.state === 'string' ? req.query.state : '';
    const bazaroooStateRaw = typeof req.query.bazarooo_state === 'string' ? req.query.bazarooo_state : '';

    // 1) Direct Google OAuth 2.0 Authorization Code flow
    if (code && stateRaw) {
      const parsedState = verifyOAuthState(stateRaw);
      if (!parsedState || parsedState.mode !== 'google_oauth') {
        res.status(400).type('text/html').send(
          renderOAuthResultHtml({
            type: 'BAZAROOO_GOOGLE_AUTH_ERROR',
            error: 'انتهت صلاحية جلسة التحقق من Google. يرجى المحاولة مرة أخرى.',
          })
        );
        return;
      }

      try {
        const status = getGoogleAuthConfigStatus(req);
        const identity = await exchangeGoogleCodeForIdentity({
          code,
          callbackUrl: status.callbackUrl,
        });

        const db = getDb();
        const nowIso = new Date().toISOString();
        const resolved = resolveGoogleIdentityAction({
          profiles: db.profiles,
          hasPasswordForUser: (userId) => db.credentials.some((c) => c.user_id === userId),
          identity,
          requestedRole: parsedState.role,
          authorizedAdminEmails: parseAdminAllowlist(process.env.ADMIN_GOOGLE_EMAILS),
          defaultCountryCode: db.platform_settings.default_country_code || 'MA',
          preferredLang: parsedState.lang,
          generateId: () => crypto.randomUUID(),
          nowIso,
        });

        if (!resolved.ok) {
          res.status(resolved.status).type('text/html').send(
            renderOAuthResultHtml({
              type: 'BAZAROOO_GOOGLE_AUTH_ERROR',
              error: resolved.error,
            })
          );
          return;
        }

        if (resolved.action === 'created') {
          if (resolved.isNewAffiliate) {
            const seed = resolved.user.full_name || resolved.user.email.split('@')[0];
            const baseRef = normalizeReferralCode(seed).slice(0, 12) || `AFF${crypto.randomUUID().slice(0, 5).toUpperCase()}`;
            let refCode = baseRef;
            let suffix = 2;
            while (db.profiles.some((p) => normalizeReferralCode(p.referral_code) === refCode)) {
              refCode = `${baseRef}-${suffix++}`;
            }
            resolved.user.referral_code = refCode;
            db.profiles.push(resolved.user);
            db.affiliate_profiles.push({
              id: crypto.randomUUID(),
              user_id: resolved.user.id,
              approval_status: 'pending',
              payout_method: 'bank_transfer',
              payout_details: '',
              country_code: resolved.user.country_code,
              phone: resolved.user.phone || '',
              clicks_count: 0,
              rejection_reason: null,
              approved_by: null,
              approved_at: null,
              is_demo: false,
              created_at: nowIso,
              updated_at: nowIso,
            });
          } else {
            if ((resolved.user.role === 'SELLER' || resolved.user.role === 'MERCHANT') && parsedState.referral_code) {
              const affMatch = resolveAffiliateByReferralCode(
                db.profiles,
                db.creators,
                parsedState.referral_code,
                db.affiliate_profiles
              );
              if (affMatch) {
                const attrResult = attributeSellerToAffiliate(
                  db.seller_affiliate_attributions,
                  {
                    id: crypto.randomUUID(),
                    sellerId: resolved.user.id,
                    affiliateId: affMatch.affiliateId,
                    creatorId: affMatch.creatorId,
                    referralCode: affMatch.referralCode,
                    isDemo: false,
                    nowIso,
                  }
                );
                if (attrResult.created && attrResult.attribution) {
                  db.seller_affiliate_attributions.push(attrResult.attribution);
                  resolved.user.referred_by_affiliate_id = affMatch.affiliateId;
                }
              }
            }
            db.profiles.push(resolved.user);
          }
          addNotification(db, {
            userId: resolved.user.id,
            title_ar: 'مرحباً بك في BAZAROOO',
            title_fr: 'Bienvenue sur BAZAROOO',
            title_en: 'Welcome to BAZAROOO',
            body_ar: 'تم إنشاء حسابك عبر Google بنجاح.',
            body_fr: 'Votre compte Google a été connecté avec succès.',
            body_en: 'Your Google account is now connected to BAZAROOO.',
            type: 'welcome',
            is_demo: false,
          });
          saveDb(db);
        } else {
          const idx = db.profiles.findIndex((p) => p.id === resolved.existingUserId);
          if (idx >= 0) db.profiles[idx] = resolved.user;
          saveDb(db);
        }

        const profile = resolved.user;
        const token = signSessionToken(profile.id, profile.role);
        setSessionCookie(res, token, req);
        res.status(200).type('text/html').send(
          renderOAuthResultHtml({
            type: 'BAZAROOO_GOOGLE_AUTH_SUCCESS',
            user: profile,
            token,
          })
        );
        return;
      } catch (err: any) {
        res.status(500).type('text/html').send(
          renderOAuthResultHtml({
            type: 'BAZAROOO_GOOGLE_AUTH_ERROR',
            error: err?.message || 'فشل إكمال تسجيل الدخول عبر Google.',
          })
        );
        return;
      }
    }

    // 2) Supabase Implicit / Hash-fragment bridge (posts #access_token to /api/auth/google/supabase-complete)
    const safeState = JSON.stringify(bazaroooStateRaw || '').replace(/</g, '\\u003c');
    res.status(200).type('text/html').send(`<!doctype html>
<html lang="ar" dir="rtl">
<head><meta charset="utf-8"><title>BAZAROOO Google Auth</title></head>
<body style="font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#FAFAFA;color:#111111;text-align:center;padding:24px;">
  <div>
    <p style="font-weight:700;font-size:16px;">جاري التحقق من حساب Google عبر Supabase...</p>
    <p style="font-size:12px;color:#666;">Verifying Google session...</p>
  </div>
  <script>
    (async function() {
      function send(msg) {
        try {
          if (window.opener && !window.opener.closed) {
            window.opener.postMessage(msg, window.location.origin);
            setTimeout(function() { window.close(); }, 150);
            return;
          }
        } catch (e) {}
        if (msg && msg.type === 'BAZAROOO_GOOGLE_AUTH_SUCCESS') {
          window.location.replace('/');
        } else {
          window.location.replace('/auth');
        }
      }
      var hash = window.location.hash ? window.location.hash.slice(1) : '';
      var hashParams = new URLSearchParams(hash);
      var queryParams = new URLSearchParams(window.location.search);
      var accessToken = hashParams.get('access_token') || '';
      var errMsg = hashParams.get('error_description') || hashParams.get('error') || queryParams.get('error_description') || queryParams.get('error');
      if (errMsg) {
        send({ type: 'BAZAROOO_GOOGLE_AUTH_ERROR', error: errMsg });
        return;
      }
      if (!accessToken) {
        send({ type: 'BAZAROOO_GOOGLE_AUTH_ERROR', error: 'لم يتم العثور على رمز التحقق من Google.' });
        return;
      }
      try {
        var r = await fetch('/api/auth/google/supabase-complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'BAZAROOO' },
          body: JSON.stringify({ access_token: accessToken, state: ${safeState} })
        });
        var data = await r.json();
        if (!r.ok) {
          send({ type: 'BAZAROOO_GOOGLE_AUTH_ERROR', error: data.error || 'فشل التحقق من Google' });
        } else {
          send({ type: 'BAZAROOO_GOOGLE_AUTH_SUCCESS', user: data.user, token: data.token });
        }
      } catch (e) {
        send({ type: 'BAZAROOO_GOOGLE_AUTH_ERROR', error: 'تعذر الاتصال بالخادم لإكمال تسجيل الدخول.' });
      }
    })();
  </script>
</body>
</html>`);
  });

  // Canonical 301 redirect when visiting a store via old/previous slug or store ID directly
  app.get('/store/:slug', (req, res, next) => {
    const db = getDb();
    const activeStores = db.stores.filter((s) => isStoreSubscriptionActive(s, db.subscriptions));
    const lookup = resolveStoreSlugLookup(activeStores, req.params.slug);
    if (lookup.store && lookup.redirectToSlug) {
      res.redirect(301, `/store/${encodeURIComponent(lookup.redirectToSlug)}`);
      return;
    }
    next();
  });

  // Obsolete creator routes redirect to main feed
  app.get(['/creators', '/creator/:username'], (_req, res) => {
    res.redirect(301, '/');
  });

  const httpServer = http.createServer(app);
  const disableHmr =
    process.env.DISABLE_HMR === 'true' ||
    (process.env.DISABLE_HMR !== 'false' && Boolean(process.env.K_SERVICE || process.env.APPLET_ID));

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
        hmr: disableHmr ? false : { server: httpServer },
        watch: disableHmr ? null : undefined,
      },
      appType: 'custom',
    });
    app.use(vite.middlewares);

    app.use('*', async (req, res, next) => {
      if (req.originalUrl.startsWith('/api') || req.originalUrl.startsWith('/uploads')) {
        next();
        return;
      }
      try {
        const indexPath = path.resolve(process.cwd(), 'index.html');
        let template = fs.readFileSync(indexPath, 'utf-8');
        template = await vite.transformIndexHtml(req.originalUrl, template);
        const meta = resolveDynamicMeta(req);
        const html = injectOpenGraphTags(template, meta);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (req, res) => {
      const indexHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf-8');
      const meta = resolveDynamicMeta(req);
      const html = injectOpenGraphTags(indexHtml, meta);
      res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
    });
  }

  const port = Number(process.env.PORT) || 3000;
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`BAZAROOO server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start BAZAROOO server:', err);
  process.exit(1);
});
