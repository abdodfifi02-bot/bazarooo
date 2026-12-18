import crypto from 'node:crypto';
import type { Router } from 'express';
import { isAdminUser } from '../shared/rbac.ts';
import { filterAutoListings, filterRealEstateListings, sanitizeSafeUrl } from '../shared/rules.ts';
import type { AutoListing, RealEstateListing } from '../shared/types.ts';
import { type AuthedRequest, recordActorAudit, requireAuth, requirePermission } from './auth.ts';
import { getDb, saveDb } from './store.ts';

function sanitizeImages(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((x) => sanitizeSafeUrl(x, { allowRelative: true }))
    .filter((x): x is string => Boolean(x))
    .slice(0, 10);
}

export function registerListingsRoutes(router: Router) {
  // ---------------- PUBLIC: BAZAROOO IMMOBILIER ----------------
  router.get('/immobilier/listings', (req: AuthedRequest, res) => {
    const db = getDb();
    const sections = db.platform_settings.enabled_sections || { market: true, immobilier: true, auto: true, business: false };
    if (sections.immobilier === false) {
      res.json({ enabled: false, categories: [], listings: [] });
      return;
    }

    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const countryCode = typeof req.query.country === 'string' ? req.query.country : undefined;
    const city = typeof req.query.city === 'string' ? req.query.city : undefined;
    const categoryId = typeof req.query.category === 'string' ? req.query.category : undefined;
    const listingType = typeof req.query.listing_type === 'string' ? req.query.listing_type : undefined;
    const propertyType = typeof req.query.property_type === 'string' ? req.query.property_type : undefined;
    const minPrice = req.query.min_price ? Number(req.query.min_price) : undefined;
    const maxPrice = req.query.max_price ? Number(req.query.max_price) : undefined;

    const filtered = filterRealEstateListings(db.real_estate_listings || [], {
      q,
      countryCode,
      city,
      categoryId,
      listingType,
      propertyType,
      minPrice,
      maxPrice,
    }).sort((a, b) => Number(Boolean(b.is_featured)) - Number(Boolean(a.is_featured)) || b.created_at.localeCompare(a.created_at));

    const uid = req.authUser?.id;
    const savedIds = new Set(
      uid
        ? (db.saved_listings || [])
            .filter((s) => s.user_id === uid && s.section === 'immobilier')
            .map((s) => s.listing_id)
        : []
    );
    const categories = db.categories.filter((c) => c.section === 'immobilier' && c.is_active);
    const profilesById = new Map(db.profiles.map((p) => [p.id, p]));
    const listings = filtered.map((item) => {
      const owner = profilesById.get(item.owner_id);
      return {
        ...item,
        owner_name: owner?.full_name || 'BAZAROOO Member',
        is_saved: savedIds.has(item.id),
      };
    });

    res.json({ enabled: true, categories, listings });
  });

  router.get('/immobilier/listings/:id', (req: AuthedRequest, res) => {
    const db = getDb();
    const item = (db.real_estate_listings || []).find((x) => x.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Listing not found' });
      return;
    }
    const uid = req.authUser?.id;
    const canSeeHidden = uid && (item.owner_id === uid || isAdminUser(req.authUser!));
    if (item.status !== 'active' && !canSeeHidden) {
      res.status(404).json({ error: 'Listing is no longer available' });
      return;
    }
    item.views_count = (item.views_count || 0) + 1;
    saveDb(db);
    const owner = db.profiles.find((p) => p.id === item.owner_id);
    const isSaved = Boolean(
      uid && (db.saved_listings || []).some((s) => s.user_id === uid && s.section === 'immobilier' && s.listing_id === item.id)
    );
    res.json({
      listing: {
        ...item,
        owner_name: owner?.full_name || 'BAZAROOO Member',
        is_saved: isSaved,
      },
    });
  });

  router.post('/immobilier/listings/:id/save', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const item = (db.real_estate_listings || []).find((x) => x.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Listing not found' });
      return;
    }
    if (!Array.isArray(db.saved_listings)) db.saved_listings = [];
    const uid = req.authUser!.id;
    const idx = db.saved_listings.findIndex(
      (s) => s.user_id === uid && s.section === 'immobilier' && s.listing_id === item.id
    );
    let saved = false;
    if (idx >= 0) {
      db.saved_listings.splice(idx, 1);
      saved = false;
    } else {
      db.saved_listings.unshift({
        id: crypto.randomUUID(),
        user_id: uid,
        section: 'immobilier',
        listing_id: item.id,
        created_at: new Date().toISOString(),
      });
      saved = true;
    }
    saveDb(db);
    res.json({ saved });
  });

  router.post('/immobilier/listings', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const sections = db.platform_settings.enabled_sections || { market: true, immobilier: true, auto: true, business: false };
    if (sections.immobilier === false && !isAdminUser(req.authUser!)) {
      res.status(403).json({ error: 'BAZAROOO Immobilier section is currently disabled' });
      return;
    }

    const body = req.body || {};
    const titleAr = String(body.title_ar || body.title_en || body.title_fr || '').trim();
    if (titleAr.length < 3) {
      res.status(400).json({ error: 'Listing title is required (minimum 3 characters)' });
      return;
    }

    const price = Number(body.price);
    if (!Number.isFinite(price) || price <= 0) {
      res.status(400).json({ error: 'Valid positive price is required' });
      return;
    }

    const countryCode = String(body.country_code || req.authUser!.country_code || 'MA').trim().toUpperCase();
    const matchedCountry = db.countries.find((c) => c.code.toUpperCase() === countryCode);
    const currencyCode = String(body.currency_code || matchedCountry?.default_currency || 'MAD').trim().toUpperCase();
    const city = String(body.city || req.authUser!.city || '').trim();
    if (!city) {
      res.status(400).json({ error: 'City is required' });
      return;
    }

    const contactPhone = String(body.contact_phone || req.authUser!.phone || '').trim();
    if (contactPhone.length < 6) {
      res.status(400).json({ error: 'Contact phone number is required' });
      return;
    }

    const immoCats = db.categories.filter((c) => c.section === 'immobilier' && c.is_active);
    const categoryId = immoCats.some((c) => c.id === body.category_id)
      ? String(body.category_id)
      : immoCats[0]?.id || 'cat-immo-apartments';

    const nowIso = new Date().toISOString();
    const listing: RealEstateListing = {
      id: `re-${crypto.randomUUID()}`,
      owner_id: req.authUser!.id,
      category_id: categoryId,
      listing_type: body.listing_type === 'rent' ? 'rent' : 'sale',
      property_type: String(body.property_type || 'apartment').trim() || 'apartment',
      title_ar: titleAr,
      title_fr: String(body.title_fr || titleAr).trim(),
      title_en: String(body.title_en || titleAr).trim(),
      description_ar: String(body.description_ar || '').trim(),
      description_fr: String(body.description_fr || body.description_ar || '').trim(),
      description_en: String(body.description_en || body.description_ar || '').trim(),
      price: Math.round(price * 100) / 100,
      currency_code: currencyCode,
      country_code: countryCode,
      city,
      neighborhood: String(body.neighborhood || '').trim(),
      area_sqm: Math.max(1, Math.floor(Number(body.area_sqm) || 80)),
      rooms: Math.max(0, Math.floor(Number(body.rooms) || 0)),
      bathrooms: Math.max(0, Math.floor(Number(body.bathrooms) || 1)),
      furnished: Boolean(body.furnished),
      images: sanitizeImages(body.images),
      contact_phone: contactPhone,
      whatsapp_phone: String(body.whatsapp_phone || contactPhone).trim(),
      status: 'active',
      views_count: 0,
      is_featured: false,
      created_at: nowIso,
      updated_at: nowIso,
    };

    db.real_estate_listings.unshift(listing);
    saveDb(db);
    res.status(201).json({ listing });
  });

  router.put('/immobilier/listings/:id', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const listing = (db.real_estate_listings || []).find((x) => x.id === req.params.id);
    if (!listing) {
      res.status(404).json({ error: 'Listing not found' });
      return;
    }
    if (listing.owner_id !== req.authUser!.id && !isAdminUser(req.authUser!)) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const body = req.body || {};
    if (typeof body.category_id === 'string' && body.category_id.trim()) {
      const immoCats = db.categories.filter((c) => c.section === 'immobilier' && c.is_active);
      if (immoCats.some((c) => c.id === body.category_id.trim())) {
        listing.category_id = body.category_id.trim();
      }
    }
    if (typeof body.title_ar === 'string' && body.title_ar.trim()) {
      listing.title_ar = body.title_ar.trim();
      listing.title_fr = typeof body.title_fr === 'string' && body.title_fr.trim() ? body.title_fr.trim() : listing.title_ar;
      listing.title_en = typeof body.title_en === 'string' && body.title_en.trim() ? body.title_en.trim() : listing.title_ar;
    }
    if (typeof body.description_ar === 'string') {
      listing.description_ar = body.description_ar.trim();
      listing.description_fr =
        typeof body.description_fr === 'string' ? body.description_fr.trim() : listing.description_ar;
      listing.description_en =
        typeof body.description_en === 'string' ? body.description_en.trim() : listing.description_ar;
    } else {
      if (typeof body.description_fr === 'string') listing.description_fr = body.description_fr.trim();
      if (typeof body.description_en === 'string') listing.description_en = body.description_en.trim();
    }
    if (body.listing_type === 'sale' || body.listing_type === 'rent') listing.listing_type = body.listing_type;
    if (typeof body.property_type === 'string' && body.property_type.trim()) listing.property_type = body.property_type.trim();
    if (Number.isFinite(Number(body.price)) && Number(body.price) > 0) listing.price = Math.round(Number(body.price) * 100) / 100;
    if (typeof body.country_code === 'string' && body.country_code.trim()) {
      listing.country_code = body.country_code.trim().toUpperCase();
    }
    if (typeof body.currency_code === 'string' && body.currency_code.trim()) {
      listing.currency_code = body.currency_code.trim().toUpperCase();
    }
    if (typeof body.city === 'string' && body.city.trim()) listing.city = body.city.trim();
    if (typeof body.neighborhood === 'string') listing.neighborhood = body.neighborhood.trim();
    if (Number.isFinite(Number(body.area_sqm)) && Number(body.area_sqm) > 0) listing.area_sqm = Math.floor(Number(body.area_sqm));
    if (Number.isFinite(Number(body.rooms))) listing.rooms = Math.max(0, Math.floor(Number(body.rooms)));
    if (Number.isFinite(Number(body.bathrooms))) listing.bathrooms = Math.max(0, Math.floor(Number(body.bathrooms)));
    if (body.furnished !== undefined) listing.furnished = Boolean(body.furnished);
    if (Array.isArray(body.images)) listing.images = sanitizeImages(body.images);
    if (typeof body.contact_phone === 'string' && body.contact_phone.trim()) listing.contact_phone = body.contact_phone.trim();
    if (typeof body.whatsapp_phone === 'string' && body.whatsapp_phone.trim()) {
      listing.whatsapp_phone = body.whatsapp_phone.trim();
    }
    if (['active', 'pending', 'hidden', 'sold', 'rented'].includes(String(body.status))) {
      listing.status = body.status;
    }
    listing.updated_at = new Date().toISOString();
    saveDb(db);
    res.json({ listing });
  });

  router.delete('/immobilier/listings/:id', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const idx = (db.real_estate_listings || []).findIndex((x) => x.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: 'Listing not found' });
      return;
    }
    const item = db.real_estate_listings[idx];
    if (item.owner_id !== req.authUser!.id && !isAdminUser(req.authUser!)) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    db.real_estate_listings.splice(idx, 1);
    db.saved_listings = (db.saved_listings || []).filter(
      (s) => !(s.section === 'immobilier' && s.listing_id === item.id)
    );
    saveDb(db);
    res.json({ ok: true });
  });

  // ---------------- PUBLIC: BAZAROOO AUTO ----------------
  router.get('/auto/listings', (req: AuthedRequest, res) => {
    const db = getDb();
    const sections = db.platform_settings.enabled_sections || { market: true, immobilier: true, auto: true, business: false };
    if (sections.auto === false) {
      res.json({ enabled: false, categories: [], listings: [] });
      return;
    }

    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const countryCode = typeof req.query.country === 'string' ? req.query.country : undefined;
    const city = typeof req.query.city === 'string' ? req.query.city : undefined;
    const categoryId = typeof req.query.category === 'string' ? req.query.category : undefined;
    const condition = typeof req.query.condition === 'string' ? req.query.condition : undefined;
    const brand = typeof req.query.brand === 'string' ? req.query.brand : undefined;
    const fuelType = typeof req.query.fuel_type === 'string' ? req.query.fuel_type : undefined;
    const transmission = typeof req.query.transmission === 'string' ? req.query.transmission : undefined;
    const minPrice = req.query.min_price ? Number(req.query.min_price) : undefined;
    const maxPrice = req.query.max_price ? Number(req.query.max_price) : undefined;
    const minYear = req.query.min_year ? Number(req.query.min_year) : undefined;

    const filtered = filterAutoListings(db.auto_listings || [], {
      q,
      countryCode,
      city,
      categoryId,
      condition,
      brand,
      fuelType,
      transmission,
      minPrice,
      maxPrice,
      minYear,
    }).sort((a, b) => Number(Boolean(b.is_featured)) - Number(Boolean(a.is_featured)) || b.created_at.localeCompare(a.created_at));

    const uid = req.authUser?.id;
    const savedIds = new Set(
      uid
        ? (db.saved_listings || [])
            .filter((s) => s.user_id === uid && s.section === 'auto')
            .map((s) => s.listing_id)
        : []
    );
    const categories = db.categories.filter((c) => c.section === 'auto' && c.is_active);
    const profilesById = new Map(db.profiles.map((p) => [p.id, p]));
    const listings = filtered.map((item) => {
      const owner = profilesById.get(item.owner_id);
      return {
        ...item,
        owner_name: owner?.full_name || 'BAZAROOO Member',
        is_saved: savedIds.has(item.id),
      };
    });

    res.json({ enabled: true, categories, listings });
  });

  router.get('/auto/listings/:id', (req: AuthedRequest, res) => {
    const db = getDb();
    const item = (db.auto_listings || []).find((x) => x.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Vehicle listing not found' });
      return;
    }
    const uid = req.authUser?.id;
    const canSeeHidden = uid && (item.owner_id === uid || isAdminUser(req.authUser!));
    if (item.status !== 'active' && !canSeeHidden) {
      res.status(404).json({ error: 'Vehicle listing is no longer available' });
      return;
    }
    item.views_count = (item.views_count || 0) + 1;
    saveDb(db);
    const owner = db.profiles.find((p) => p.id === item.owner_id);
    const isSaved = Boolean(
      uid && (db.saved_listings || []).some((s) => s.user_id === uid && s.section === 'auto' && s.listing_id === item.id)
    );
    res.json({
      listing: {
        ...item,
        owner_name: owner?.full_name || 'BAZAROOO Member',
        is_saved: isSaved,
      },
    });
  });

  router.post('/auto/listings/:id/save', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const item = (db.auto_listings || []).find((x) => x.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Vehicle listing not found' });
      return;
    }
    if (!Array.isArray(db.saved_listings)) db.saved_listings = [];
    const uid = req.authUser!.id;
    const idx = db.saved_listings.findIndex(
      (s) => s.user_id === uid && s.section === 'auto' && s.listing_id === item.id
    );
    let saved = false;
    if (idx >= 0) {
      db.saved_listings.splice(idx, 1);
      saved = false;
    } else {
      db.saved_listings.unshift({
        id: crypto.randomUUID(),
        user_id: uid,
        section: 'auto',
        listing_id: item.id,
        created_at: new Date().toISOString(),
      });
      saved = true;
    }
    saveDb(db);
    res.json({ saved });
  });

  router.post('/auto/listings', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const sections = db.platform_settings.enabled_sections || { market: true, immobilier: true, auto: true, business: false };
    if (sections.auto === false && !isAdminUser(req.authUser!)) {
      res.status(403).json({ error: 'BAZAROOO Auto section is currently disabled' });
      return;
    }

    const body = req.body || {};
    const brand = String(body.brand || '').trim();
    const model = String(body.model || '').trim();
    const titleAr = String(body.title_ar || `${brand} ${model}`.trim() || body.title_en || '').trim();
    if (titleAr.length < 3 || !brand) {
      res.status(400).json({ error: 'Vehicle brand and title are required' });
      return;
    }

    const price = Number(body.price);
    if (!Number.isFinite(price) || price <= 0) {
      res.status(400).json({ error: 'Valid positive price is required' });
      return;
    }

    const countryCode = String(body.country_code || req.authUser!.country_code || 'MA').trim().toUpperCase();
    const matchedCountry = db.countries.find((c) => c.code.toUpperCase() === countryCode);
    const currencyCode = String(body.currency_code || matchedCountry?.default_currency || 'MAD').trim().toUpperCase();
    const city = String(body.city || req.authUser!.city || '').trim();
    if (!city) {
      res.status(400).json({ error: 'City is required' });
      return;
    }

    const contactPhone = String(body.contact_phone || req.authUser!.phone || '').trim();
    if (contactPhone.length < 6) {
      res.status(400).json({ error: 'Contact phone number is required' });
      return;
    }

    const autoCats = db.categories.filter((c) => c.section === 'auto' && c.is_active);
    const categoryId = autoCats.some((c) => c.id === body.category_id)
      ? String(body.category_id)
      : autoCats[0]?.id || 'cat-auto-cars';

    const nowIso = new Date().toISOString();
    const listing: AutoListing = {
      id: `au-${crypto.randomUUID()}`,
      owner_id: req.authUser!.id,
      category_id: categoryId,
      condition: body.condition === 'new' ? 'new' : 'used',
      brand,
      model: model || 'Standard',
      year: Math.max(1970, Math.min(2030, Math.floor(Number(body.year) || new Date().getFullYear()))),
      mileage_km: Math.max(0, Math.floor(Number(body.mileage_km) || 0)),
      fuel_type: String(body.fuel_type || 'diesel').trim() || 'diesel',
      transmission: String(body.transmission || 'manual').trim() || 'manual',
      title_ar: titleAr,
      title_fr: String(body.title_fr || titleAr).trim(),
      title_en: String(body.title_en || titleAr).trim(),
      description_ar: String(body.description_ar || '').trim(),
      description_fr: String(body.description_fr || body.description_ar || '').trim(),
      description_en: String(body.description_en || body.description_ar || '').trim(),
      price: Math.round(price * 100) / 100,
      currency_code: currencyCode,
      country_code: countryCode,
      city,
      images: sanitizeImages(body.images),
      contact_phone: contactPhone,
      whatsapp_phone: String(body.whatsapp_phone || contactPhone).trim(),
      status: 'active',
      views_count: 0,
      is_featured: false,
      created_at: nowIso,
      updated_at: nowIso,
    };

    db.auto_listings.unshift(listing);
    saveDb(db);
    res.status(201).json({ listing });
  });

  router.put('/auto/listings/:id', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const listing = (db.auto_listings || []).find((x) => x.id === req.params.id);
    if (!listing) {
      res.status(404).json({ error: 'Vehicle listing not found' });
      return;
    }
    if (listing.owner_id !== req.authUser!.id && !isAdminUser(req.authUser!)) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const body = req.body || {};
    if (typeof body.category_id === 'string' && body.category_id.trim()) {
      const autoCats = db.categories.filter((c) => c.section === 'auto' && c.is_active);
      if (autoCats.some((c) => c.id === body.category_id.trim())) {
        listing.category_id = body.category_id.trim();
      }
    }
    if (typeof body.brand === 'string' && body.brand.trim()) listing.brand = body.brand.trim();
    if (typeof body.model === 'string' && body.model.trim()) listing.model = body.model.trim();
    if (typeof body.title_ar === 'string' && body.title_ar.trim()) {
      listing.title_ar = body.title_ar.trim();
      listing.title_fr = typeof body.title_fr === 'string' && body.title_fr.trim() ? body.title_fr.trim() : listing.title_ar;
      listing.title_en = typeof body.title_en === 'string' && body.title_en.trim() ? body.title_en.trim() : listing.title_ar;
    }
    if (typeof body.description_ar === 'string') {
      listing.description_ar = body.description_ar.trim();
      listing.description_fr =
        typeof body.description_fr === 'string' ? body.description_fr.trim() : listing.description_ar;
      listing.description_en =
        typeof body.description_en === 'string' ? body.description_en.trim() : listing.description_ar;
    } else {
      if (typeof body.description_fr === 'string') listing.description_fr = body.description_fr.trim();
      if (typeof body.description_en === 'string') listing.description_en = body.description_en.trim();
    }
    if (body.condition === 'new' || body.condition === 'used') listing.condition = body.condition;
    if (Number.isFinite(Number(body.year))) listing.year = Math.max(1970, Math.floor(Number(body.year)));
    if (Number.isFinite(Number(body.mileage_km))) listing.mileage_km = Math.max(0, Math.floor(Number(body.mileage_km)));
    if (typeof body.fuel_type === 'string' && body.fuel_type.trim()) listing.fuel_type = body.fuel_type.trim();
    if (typeof body.transmission === 'string' && body.transmission.trim()) listing.transmission = body.transmission.trim();
    if (Number.isFinite(Number(body.price)) && Number(body.price) > 0) listing.price = Math.round(Number(body.price) * 100) / 100;
    if (typeof body.country_code === 'string' && body.country_code.trim()) {
      listing.country_code = body.country_code.trim().toUpperCase();
    }
    if (typeof body.currency_code === 'string' && body.currency_code.trim()) {
      listing.currency_code = body.currency_code.trim().toUpperCase();
    }
    if (typeof body.city === 'string' && body.city.trim()) listing.city = body.city.trim();
    if (Array.isArray(body.images)) listing.images = sanitizeImages(body.images);
    if (typeof body.contact_phone === 'string' && body.contact_phone.trim()) listing.contact_phone = body.contact_phone.trim();
    if (typeof body.whatsapp_phone === 'string' && body.whatsapp_phone.trim()) {
      listing.whatsapp_phone = body.whatsapp_phone.trim();
    }
    if (['active', 'pending', 'hidden', 'sold'].includes(String(body.status))) {
      listing.status = body.status;
    }
    listing.updated_at = new Date().toISOString();
    saveDb(db);
    res.json({ listing });
  });

  router.delete('/auto/listings/:id', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const idx = (db.auto_listings || []).findIndex((x) => x.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: 'Vehicle listing not found' });
      return;
    }
    const item = db.auto_listings[idx];
    if (item.owner_id !== req.authUser!.id && !isAdminUser(req.authUser!)) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    db.auto_listings.splice(idx, 1);
    db.saved_listings = (db.saved_listings || []).filter(
      (s) => !(s.section === 'auto' && s.listing_id === item.id)
    );
    saveDb(db);
    res.json({ ok: true });
  });

  // ---------------- USER OWN & SAVED LISTINGS ----------------
  router.get('/my/listings', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const uid = req.authUser!.id;
    res.json({
      immobilier: (db.real_estate_listings || []).filter((x) => x.owner_id === uid),
      auto: (db.auto_listings || []).filter((x) => x.owner_id === uid),
    });
  });

  router.get('/my/saved-listings', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const uid = req.authUser!.id;
    const saved = (db.saved_listings || []).filter((s) => s.user_id === uid);
    const immoSavedIds = new Set(saved.filter((s) => s.section === 'immobilier').map((s) => s.listing_id));
    const autoSavedIds = new Set(saved.filter((s) => s.section === 'auto').map((s) => s.listing_id));
    const profilesById = new Map(db.profiles.map((p) => [p.id, p]));
    res.json({
      immobilier: (db.real_estate_listings || [])
        .filter((x) => immoSavedIds.has(x.id))
        .map((item) => ({
          ...item,
          owner_name: profilesById.get(item.owner_id)?.full_name || 'BAZAROOO Member',
          is_saved: true,
        })),
      auto: (db.auto_listings || [])
        .filter((x) => autoSavedIds.has(x.id))
        .map((item) => ({
          ...item,
          owner_name: profilesById.get(item.owner_id)?.full_name || 'BAZAROOO Member',
          is_saved: true,
        })),
    });
  });

  // ---------------- ADMIN / EMPLOYEE LISTINGS MODERATION ----------------
  router.get('/admin/listings', requirePermission('manage_listings', 'manage_products', 'view_products'), (_req, res) => {
    const db = getDb();
    const profilesById = new Map(db.profiles.map((p) => [p.id, p]));
    const enrichOwner = (ownerId: string) => {
      const owner = profilesById.get(ownerId);
      return owner ? { id: owner.id, full_name: owner.full_name, email: owner.email } : null;
    };
    res.json({
      immobilier: (db.real_estate_listings || []).map((item) => ({ ...item, owner: enrichOwner(item.owner_id) })),
      auto: (db.auto_listings || []).map((item) => ({ ...item, owner: enrichOwner(item.owner_id) })),
    });
  });

  router.patch('/admin/listings/:section/:id', requirePermission('manage_listings'), (req: AuthedRequest, res) => {
    const db = getDb();
    const { section, id } = req.params;
    const body = req.body || {};

    if (section === 'immobilier') {
      const item = (db.real_estate_listings || []).find((x) => x.id === id);
      if (!item) {
        res.status(404).json({ error: 'Real estate listing not found' });
        return;
      }
      if (['active', 'pending', 'hidden', 'sold', 'rented'].includes(String(body.status))) {
        item.status = body.status;
      }
      if (body.is_featured !== undefined) item.is_featured = Boolean(body.is_featured);
      item.updated_at = new Date().toISOString();
      recordActorAudit(db, req, 'MODERATE_REAL_ESTATE_LISTING', 'real_estate_listing', id, { status: item.status, is_featured: item.is_featured });
      saveDb(db);
      res.json({ listing: item });
      return;
    }

    if (section === 'auto') {
      const item = (db.auto_listings || []).find((x) => x.id === id);
      if (!item) {
        res.status(404).json({ error: 'Auto listing not found' });
        return;
      }
      if (['active', 'pending', 'hidden', 'sold'].includes(String(body.status))) {
        item.status = body.status;
      }
      if (body.is_featured !== undefined) item.is_featured = Boolean(body.is_featured);
      item.updated_at = new Date().toISOString();
      recordActorAudit(db, req, 'MODERATE_AUTO_LISTING', 'auto_listing', id, { status: item.status, is_featured: item.is_featured });
      saveDb(db);
      res.json({ listing: item });
      return;
    }

    res.status(400).json({ error: 'Invalid section' });
  });

  router.delete('/admin/listings/:section/:id', requirePermission('manage_listings'), (req: AuthedRequest, res) => {
    const db = getDb();
    const { section, id } = req.params;
    if (section === 'immobilier') {
      const idx = (db.real_estate_listings || []).findIndex((x) => x.id === id);
      if (idx < 0) {
        res.status(404).json({ error: 'Real estate listing not found' });
        return;
      }
      db.real_estate_listings.splice(idx, 1);
      recordActorAudit(db, req, 'DELETE_REAL_ESTATE_LISTING', 'real_estate_listing', id);
      saveDb(db);
      res.json({ ok: true });
      return;
    }
    if (section === 'auto') {
      const idx = (db.auto_listings || []).findIndex((x) => x.id === id);
      if (idx < 0) {
        res.status(404).json({ error: 'Auto listing not found' });
        return;
      }
      db.auto_listings.splice(idx, 1);
      recordActorAudit(db, req, 'DELETE_AUTO_LISTING', 'auto_listing', id);
      saveDb(db);
      res.json({ ok: true });
      return;
    }
    res.status(400).json({ error: 'Invalid section' });
  });
}
