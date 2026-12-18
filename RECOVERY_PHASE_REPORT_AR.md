# تقرير مرحلة استعادة BAZAROOO

## الحالة التنفيذية

تمت استعادة المشروع داخل فرع GitHub مستقل باسم `recovery/full-supabase-migration`. أُنشئ Pull Request رقم 1 إلى `main`، ولم يُنفذ merge أو Cloudflare deployment أو migration جديدة على Supabase. لم تُحذف جداول أو أعمدة أو بيانات.

المشروع غير Production Ready حتى الآن لأن معظم المسارات ما زالت تعتمد على JSON المحلي، ولأن RPCs التجارية الذرية لم تُطبق أو تُختبر ضد Supabase الحقيقي.

## حالة migrations 012–018

| Migration | الحالة | القرار |
|---|---|---|
| 012 الأصلية | لم تُطبق | تحتوي `DROP TABLE ... CASCADE` لجداول Safe Deal و`DROP COLUMN` لأعمدة إعدادات Safe Deal، لذلك تبقى ممنوعة |
| 012 additive recovery | طُبقت سابقًا | حافظت على جداول Safe Deal والأعمدة `safe_deal_enabled` و`safe_deal_fee_percent` و`demo_mode_enabled` |
| 013 الأصلية | لم تُطبق | تحتوي حذف `safe_deal_milestones`، لذلك تبقى ممنوعة |
| 013 additive recovery | طُبقت سابقًا | حافظت على Safe Deal وأضافت التغييرات المطلوبة دون الحذف المدمّر |
| 014 | طُبقت سابقًا | Official Store team وemployee workflows وvariants وapproval workflows |
| 015 | طُبقت سابقًا | reconciliation للجداول والأعمدة الناقصة، دون حذف بيانات |
| 016 | طُبقت سابقًا واختُبرت | Auth links وserver-side roles وRLS وguard triggers |
| 017 | طُبقت سابقًا | `updated_at` function وtriggers |
| 018 | طُبقت سابقًا واختُبرت بنسخة fixtures مصححة | legacy account reconciliation وaccount claims |
| 019–021 | طُبقت سابقًا واختُبرت | security hardening وgrants وaffiliate function hardening |

آخر تدقيق مسجل للقاعدة يثبت وجود 72 جدولًا عامًا، وتفعيل RLS على 72 من 72، ووجود 8 من 8 جداول Safe Deal مع RLS، وبقاء أعمدة إعدادات Safe Deal الثلاثة.

## المسارات المرتبطة بـSupabase

المساران التاليان يعملان خلف `BAZAROOO_PERSISTENCE=supabase`:

- `GET /api/products`: قراءة products وstores وcategories وcountries وsubscriptions وproduct_videos وproduct_reviews وproduct_favorites عبر Supabase REST server-side.
- `GET /api/stores`: قراءة stores وcountries وsubscriptions وproducts وproduct_videos وstories وstore_follows عبر Supabase REST server-side.

المفتاح المستخدم في هذه الطبقة هو `SUPABASE_SERVICE_ROLE_KEY` داخل الخادم فقط. لا يتم إرساله إلى الواجهة.

## مسار atomic commerce المضاف محليًا

أضيفت مسودة recovery migration باسم `022_atomic_commerce_operations.sql`. لم تُطبق على Supabase.

تحتوي المسودة على RPCs additive:

- `bazarooo_create_order_atomic`: يتحقق من المنتج والمتجر والمخزون والدولة، يقفل coupon row عند استعماله، يحسب السعر، ويكتب order وorder_item داخل transaction واحدة.
- `bazarooo_transition_order_atomic`: يقفل order، ويخصم أو يسترجع المخزون مرة واحدة وفق `stock_deducted`، ثم يغيّر حالة الطلب داخل transaction واحدة.

أضيف transport server-side لهذه RPCs، وربط `POST /api/orders` بها فقط عند تفعيل:

```env
BAZAROOO_PERSISTENCE=supabase
BAZAROOO_ATOMIC_COMMERCE=true
```

لن يعمل هذا المسار في بيئة Supabase قبل تطبيق RPC migration بعد مراجعة وموافقة صريحة واختبار معزول.

## المسارات التي ما زالت تستخدم JSON

ما زالت `getDb()` و`saveDb()` مستخدمة في جميع المسارات التالية:

| الملف | getDb | saveDb |
|---|---:|---:|
| `src/server/routes.ts` | 115 | 81 |
| `src/server/masterRoutes.ts` | 38 | 26 |
| `src/server/officialTeamRoutes.ts` | 28 | 18 |
| `src/server/listingsRoutes.ts` | 17 | 14 |
| `src/server/mediaRoutes.ts` | 5 | 4 |
| `server.ts` | 6 | 4 |
| `src/server/auth.ts` | 1 | 0 |
| `src/server/store.ts` | 1 | 4 |

ومن أهم المجموعات التي لم تُنقل بعد:

- إنشاء وتحديث حالات الطلبات من المسارات الإدارية وOfficial Store.
- قراءة `orders/my` وbest sellers والتقارير.
- المدفوعات وPayPal وbank transfers والـrefunds والـcommissions.
- subscriptions وaffiliate withdrawals وwallet/payout flows.
- إنشاء وتحديث المنتجات والمخزون من seller/admin/official team.
- media uploads وstories وreels والتعليقات والإعجابات.
- listings العقارية وAuto وsaved listings.
- store reviews وfollows وإعدادات المتاجر.
- admin وemployee وsupport workflows.

## نتائج الاختبارات

| الفحص | النتيجة |
|---|---:|
| `npm run lint` | ناجح |
| `npm run typecheck:worker` | ناجح |
| `npm test` | 114 ناجحة، و1 integration test متخطى لغياب credentials |
| `npm run build` | ناجح مع تحذيرات Vite وchunk size |
| `npm run build:worker` | ناجح كـdry-run، دون bindings أو نشر |
| Supabase real integration | لم يُنفذ؛ `SUPABASE_URL` وcredentials غير موجودة |
| RPC transaction test ضد Supabase | لم يُنفذ؛ migration 022 غير مطبقة |

اختبارات الوحدة الحالية تشمل mock REST وRPC payload checks وvisibility وpagination وerror handling وعدم تسريب service key.

## Worker وCloudflare

الـWorker الحالي لا يستضيف Express API الكامل. هو Worker جزئي لمسارات health/auth وcatch-all 404، بينما Express هو الذي يملك API الكامل.

للاستضافة الصحيحة على Cloudflare يجب اختيار أحد المسارين قبل النشر:

1. تشغيل Express API على runtime Node متوافق، وربط Cloudflare Pages أو Worker بالـAPI عبر origin واضح، مع عدم توجيه API الحالي إلى Worker الجزئي.
2. إعادة تنفيذ كل API routes المطلوبة داخل Hono/Workers، مع نقل عمليات الكتابة إلى Supabase RPCs أو APIs آمنة، ثم اختبار parity route-by-route. هذا ليس مكتملًا حاليًا.

لم يُغير Cloudflare configuration ولم يتم أي deployment.

## GitHub Recovery Branch وPull Request

- الفرع: `recovery/full-supabase-migration`
- commit: `ad4b095c1dceedecda4142de0cca3a77671397f0`
- Pull Request: https://github.com/abdodfifi02-bot/bazarooo/pull/1
- الحالة: مفتوح، غير مدموج، ولا يوجد deployment.

## الملفات التي تغيرت في هذه المرحلة

- `src/server/supabaseRepository.ts`
- `src/server/routes.ts`
- `scripts/supabaseRepository.test.ts`
- `scripts/supabase.integration.test.ts`
- `supabase/recovery/022_atomic_commerce_operations.sql`
- `RECOVERY_PHASE_REPORT_AR.md`

## ما يلزم قبل النشر

1. مراجعة migration 022 وموافقة صريحة قبل تطبيقها على مشروع BAZAROOO فقط.
2. تشغيل integration tests بcredentials runtime الصحيحة وبfixtures معزولة أو harness transaction-safe.
3. نقل كل feature slice تدريجيًا مع parity tests، بدءًا من order status transitions ثم products/inventory ثم payments/subscriptions ثم affiliate/wallet ثم media/admin.
4. إضافة RPCs ذرية للـpayments والـrefunds والـwallet/withdrawals، وعدم تنفيذ هذه العمليات عبر read-modify-write في الذاكرة.
5. تشغيل الاختبارات الحقيقية لـnormal users وadmins وsuper admins وunauthenticated users وlinked accounts ضد Supabase.
6. توحيد runtime architecture للـExpress API والـWorker قبل أي Cloudflare staging.
7. مراجعة Pull Request الحالي ثم تنفيذ merge فقط بعد موافقة منفصلة.
8. طلب موافقة منفصلة قبل تطبيق migrations أو إجراء أي نشر أو تغيير DNS.


## ملحق تحديث Cloudflare staging — 18 ديسمبر 2026

تم إنشاء staging فعلي والتحقق منه خارجياً، مع إبقاء production دون نشر:

- Pages project: `bazarooo-web-staging`
- آخر Pages deployment ناجح: `https://84815b35.bazarooo-web-staging.pages.dev`
- Worker staging: `https://bazarooo-api-staging.abdodfifi02.workers.dev`
- آخر commit على الفرع: `9a659d713df00a57cb9a4a72a71a51a04d824756`
- Pull Request: https://github.com/abdodfifi02-bot/bazarooo/pull/1 — ما زال مفتوحاً وغير مدموج.
- تم ضبط `VITE_API_BASE_URL` في Pages preview وproduction ليشير إلى Worker staging، دون وضع أي service key في الواجهة.

التحقق الخارجي الفعلي:

- Pages `/` و`/marketplace`: HTTP 200 وتظهر واجهة BAZAROOO العربية.
- Worker `/api/health`: HTTP 200، وجميع متغيرات Supabase و`SESSION_SECRET` المخصصة للـstaging ظاهرة كـconfigured دون كشف قيمها، وPayPal غير مفعّل.
- Worker `/api/products?limit=5`: HTTP 200، استجابة Supabase حقيقية بشكل `{ products, total, hasMore, limit, offset }`؛ القاعدة الحالية فارغة لذلك `total=0`.
- Worker `/api/stores?limit=5`: HTTP 200 باستجابة Supabase حقيقية؛ `total=0`.
- Worker `/api/bootstrap`: HTTP 200، والجداول العامة تعيد مصفوفات فارغة لأن قاعدة staging الحالية فارغة.
- Worker `/api/me` بلا token: بقي محمياً ويرفض الطلب غير الموثق.
- Pages `/api/health`: لا يُعامل كـbackend، ويعيد صفحة 404؛ وهذا مقصود لأن API منفصل على Worker ولا يوجد SPA fallback لمسارات API.

### ما تم ترحيله إلى Worker فعلياً

المصدر Hono في `worker/` أصبح يحتوي routes عامة لـ`GET /api/products` و`GET /api/stores` و`GET /api/stores/:value` و`GET /api/bootstrap`، مع قراءة server-side من Supabase وعدم استخدام JSON المحلي. تم نشر نسخة staging مكافئة عبر Cloudflare API، واختبارها خارجياً. ما زالت عمليات الكتابة والمصادقة الكاملة والطلبات والمخزون والمدفوعات والمحفظة وSafe Deal والرفع ولوحات seller/admin غير مكتملة على Worker.

### نتائج التحقق الأخيرة

- `npm test`: 114 ناجحة، و1 متخطى، و0 فاشلة.
- `npm run lint`: ناجح.
- `npm run typecheck:worker`: ناجح.
- `npm run build:worker`: ناجح كـdry-run.
- Pages build/deploy: ناجح.

**الحكم:** staging frontend وcatalog read API يعملان فعلياً، لكن المشروع ليس Production Ready. لا يجوز نشر production أو توجيه جميع API routes إليه قبل إكمال route parity واختبارات Auth/RLS والكتابة الذرية والرفع وSafe Deal والمدفوعات.
