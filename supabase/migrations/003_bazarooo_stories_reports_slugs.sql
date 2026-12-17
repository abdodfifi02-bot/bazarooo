-- BAZAROOO Upgrade Migration: Store slugs history, Store Stories, Story Views, Reports, Story Settings

ALTER TABLE IF EXISTS public.stores
  ADD COLUMN IF NOT EXISTS previous_slugs TEXT[] DEFAULT '{}'::TEXT[],
  ADD COLUMN IF NOT EXISTS category_id TEXT,
  ADD COLUMN IF NOT EXISTS banner_position TEXT DEFAULT 'center';

ALTER TABLE IF EXISTS public.platform_settings
  ADD COLUMN IF NOT EXISTS story_duration_hours INTEGER DEFAULT 24,
  ADD COLUMN IF NOT EXISTS story_max_video_seconds INTEGER DEFAULT 30,
  ADD COLUMN IF NOT EXISTS story_max_file_mb INTEGER DEFAULT 15;

CREATE TABLE IF NOT EXISTS public.stories (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  store_id text NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  seller_id text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  media_type TEXT NOT NULL CHECK (media_type IN ('image', 'video')),
  media_url TEXT NOT NULL,
  caption TEXT DEFAULT '',
  product_id text REFERENCES public.products(id) ON DELETE SET NULL,
  views_count INTEGER DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  is_active BOOLEAN DEFAULT true,
  is_suspended BOOLEAN DEFAULT false,
  is_demo BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_stories_store_expires ON public.stories(store_id, expires_at);

CREATE TABLE IF NOT EXISTS public.story_views (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  story_id text NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  viewer_id text REFERENCES public.profiles(id) ON DELETE SET NULL,
  viewer_key TEXT NOT NULL,
  viewer_name TEXT,
  viewed_at TIMESTAMPTZ DEFAULT now(),
  is_demo BOOLEAN DEFAULT false
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_story_views_unique ON public.story_views(story_id, viewer_key);

CREATE TABLE IF NOT EXISTS public.reports (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  reporter_id text REFERENCES public.profiles(id) ON DELETE SET NULL,
  reporter_email TEXT,
  target_type TEXT NOT NULL CHECK (target_type IN ('store', 'product', 'video', 'story')),
  target_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  details TEXT DEFAULT '',
  status TEXT DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'resolved', 'dismissed')),
  admin_note TEXT,
  reviewed_by text REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  is_demo BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.stories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.story_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
