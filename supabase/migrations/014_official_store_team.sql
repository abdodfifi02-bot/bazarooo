-- BAZAROOO Official Store Team & Employee Management System Migration (014)
-- Additive schema for:
-- 1. Official Store team assignment & approval gate on employees
-- 2. Official Store product variants (sizes/colors), soft-archive & internal employee attribution
-- 3. Reels (product_videos) & Stories approval workflow, hashtags & internal employee attribution
-- 4. Employee internal tasks (employee_tasks)
-- 5. Official Store Customer Support inquiries & escalation (store_inquiries)
-- 6. Immutable employee_activity_logs & strict Official Store RLS policies

-- 1. Extend employees for Official Store team & optional content approval gate
ALTER TABLE IF EXISTS public.employees
  ADD COLUMN IF NOT EXISTS store_id text REFERENCES public.stores(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS requires_content_approval BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT '';

-- 2. Extend products for sizes, colors, variants, soft-archive, and internal employee attribution
ALTER TABLE IF EXISTS public.products
  ADD COLUMN IF NOT EXISTS sizes TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS colors TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS variants JSONB NOT NULL DEFAULT '[]'::JSONB,
  ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS created_by_employee_id text REFERENCES public.employees(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_by_employee_id text REFERENCES public.employees(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_products_store_archived
  ON public.products (store_id, is_archived, status);

-- 3. Extend Reels (product_videos) & Stories for Official Store team publishing & approval workflow
ALTER TABLE IF EXISTS public.product_videos
  ADD COLUMN IF NOT EXISTS employee_id text REFERENCES public.employees(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_by_employee_id text REFERENCES public.employees(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'published'
    CHECK (approval_status IN ('published', 'draft', 'pending_approval')),
  ADD COLUMN IF NOT EXISTS hashtags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS approved_by text REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ DEFAULT NULL;

ALTER TABLE IF EXISTS public.stories
  ADD COLUMN IF NOT EXISTS employee_id text REFERENCES public.employees(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_by_employee_id text REFERENCES public.employees(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'published'
    CHECK (approval_status IN ('published', 'draft', 'pending_approval')),
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS approved_by text REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_product_videos_approval
  ON public.product_videos (store_id, approval_status, is_active);

-- 4. Seed / refresh default Content Manager preset role
INSERT INTO public.employee_roles (id, code, name_ar, name_fr, name_en, description_ar, description_en, permissions, is_system)
VALUES (
  'role-content_manager',
  'content_manager',
  'مدير المحتوى والريلز',
  'Responsable Contenu & Reels',
  'Content Manager',
  'نشر الريلز والقصص لمتجر BAZAROOO الرسمي وربط أو فك ربط المنتجات.',
  'Publish Official Store Reels and Stories, edit captions, and link/unlink products.',
  ARRAY['manage_official_store', 'publish_reels', 'manage_reels', 'publish_stories', 'view_products']::TEXT[],
  TRUE
)
ON CONFLICT (code) DO UPDATE SET
  name_ar = EXCLUDED.name_ar,
  name_fr = EXCLUDED.name_fr,
  name_en = EXCLUDED.name_en,
  permissions = EXCLUDED.permissions,
  updated_at = NOW();

-- 5. Employee Internal Tasks table
CREATE TABLE IF NOT EXISTS public.employee_tasks (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  employee_id text NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  store_id text REFERENCES public.stores(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'submitted_for_review', 'completed', 'cancelled')),
  due_date TIMESTAMPTZ,
  assigned_by text REFERENCES public.profiles(id) ON DELETE SET NULL,
  employee_note TEXT NOT NULL DEFAULT '',
  admin_feedback TEXT NOT NULL DEFAULT '',
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_employee_tasks_emp_status
  ON public.employee_tasks (employee_id, status);

ALTER TABLE public.employee_tasks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Super admin manages all employee tasks" ON public.employee_tasks;
CREATE POLICY "Super admin manages all employee tasks" ON public.employee_tasks
  FOR ALL USING (public.is_super_admin());

DROP POLICY IF EXISTS "Employees read own tasks" ON public.employee_tasks;
CREATE POLICY "Employees read own tasks" ON public.employee_tasks
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.id = employee_tasks.employee_id AND e.user_id = auth.uid()::text AND e.status = 'active'
    )
  );

DROP POLICY IF EXISTS "Employees update own active task status" ON public.employee_tasks;
CREATE POLICY "Employees update own active task status" ON public.employee_tasks
  FOR UPDATE USING (
    EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.id = employee_tasks.employee_id AND e.user_id = auth.uid()::text AND e.status = 'active'
    )
  );

-- 6. Official Store Customer Support Inquiries & Admin Escalations
CREATE TABLE IF NOT EXISTS public.store_inquiries (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  store_id text NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  product_id text REFERENCES public.products(id) ON DELETE SET NULL,
  order_id text REFERENCES public.orders(id) ON DELETE SET NULL,
  customer_id text REFERENCES public.profiles(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL DEFAULT '',
  customer_phone TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'replied', 'escalated', 'resolved')),
  assigned_employee_id text REFERENCES public.employees(id) ON DELETE SET NULL,
  escalated_to_admin BOOLEAN NOT NULL DEFAULT FALSE,
  escalation_reason TEXT,
  escalated_by_employee_id text REFERENCES public.employees(id) ON DELETE SET NULL,
  escalated_at TIMESTAMPTZ,
  replies JSONB NOT NULL DEFAULT '[]'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_store_inquiries_store_status
  ON public.store_inquiries (store_id, status);

ALTER TABLE public.store_inquiries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Customers create inquiries" ON public.store_inquiries;
CREATE POLICY "Customers create inquiries" ON public.store_inquiries
  FOR INSERT WITH CHECK (auth.uid()::text IS NULL OR customer_id = auth.uid()::text);

DROP POLICY IF EXISTS "Customers read own inquiries" ON public.store_inquiries;
CREATE POLICY "Customers read own inquiries" ON public.store_inquiries
  FOR SELECT USING (
    customer_id = auth.uid()::text
    OR public.is_super_admin()
    OR public.has_employee_permission('manage_support')
  );

DROP POLICY IF EXISTS "Support employees and admin update inquiries" ON public.store_inquiries;
CREATE POLICY "Support employees and admin update inquiries" ON public.store_inquiries
  FOR UPDATE USING (
    public.is_super_admin()
    OR public.has_employee_permission('manage_support')
  );

-- 7. Official Store team RLS checks on products, product_videos, stories & orders
DROP POLICY IF EXISTS "Official team manages official store products" ON public.products;
CREATE POLICY "Official team manages official store products" ON public.products
  FOR ALL USING (
    public.has_employee_permission('manage_products')
    AND EXISTS (SELECT 1 FROM public.stores s WHERE s.id = products.store_id AND s.is_official = TRUE)
  );

DROP POLICY IF EXISTS "Official team manages official store reels" ON public.product_videos;
CREATE POLICY "Official team manages official store reels" ON public.product_videos
  FOR ALL USING (
    (public.has_employee_permission('publish_reels') OR public.has_employee_permission('manage_reels'))
    AND EXISTS (SELECT 1 FROM public.stores s WHERE s.id = product_videos.store_id AND s.is_official = TRUE)
  );

DROP POLICY IF EXISTS "Official team manages official store stories" ON public.stories;
CREATE POLICY "Official team manages official store stories" ON public.stories
  FOR ALL USING (
    public.has_employee_permission('publish_stories')
    AND EXISTS (SELECT 1 FROM public.stores s WHERE s.id = stories.store_id AND s.is_official = TRUE)
  );

-- 8. Protect employee_activity_logs from mutation or deletion by non-admins
DROP POLICY IF EXISTS employee_activity_super_admin_all ON public.employee_activity_logs;
CREATE POLICY employee_activity_super_admin_select ON public.employee_activity_logs
  FOR SELECT USING (public.is_super_admin() OR user_id = auth.uid()::text);

CREATE POLICY employee_activity_insert_only ON public.employee_activity_logs
  FOR INSERT WITH CHECK (public.is_super_admin() OR user_id = auth.uid()::text);
