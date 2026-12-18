# BAZAROOO — تقرير التسليم إلى Claude Code

تاريخ التسليم: 2026-12-18
الفرع: `recovery/full-supabase-migration`

## الهدف

هذه النسخة هي آخر حالة مكتملة من ترحيل BAZAROOO إلى Cloudflare Workers مع الحفاظ على الواجهة الحالية، قاعدة Supabase، وبنية Safe Deal. لا يتضمن هذا التسليم أي merge إلى `main` أو نشر production أو تغييرات إضافية على Supabase.

## حالة Git

- الفرع المحلي: `recovery/full-supabase-migration`
- آخر commit سابق: `049170c` — `Document verified Cloudflare staging status`
- التغييرات الجديدة في هذا التسليم تشمل Worker Authentication، معالجة تأكيد البريد، اختبارات auth، وتعديل واجهة التسجيل.
- تم فحص `git status` وضم جميع الملفات المعدلة وغير المتتبعة المقصودة إلى commit التسليم.
- لا توجد ملفات أسرار أو ملفات `.env` فعلية ضمن التسليم. الملف الوحيد من هذا النوع هو `.env.example`، ولا يحتوي قيمًا سرية.

## الملفات المضافة أو المعدلة

- `worker/auth-service.ts`
  - تسجيل المستخدم عبر Supabase Auth.
  - تسجيل الدخول.
  - استرجاع كلمة المرور.
  - قراءة وتحديث profile عبر PostgREST باستخدام service role من Worker secret.
  - قراءة role من قاعدة البيانات وعدم الوثوق بدور قادم من العميل.
  - إرجاع `202` مع `requires_email_confirmation` عندما لا يعيد Supabase جلسة بعد التسجيل.
- `worker/app.ts`
  - إضافة `/api/auth/me`.
  - إضافة `/api/auth/register`.
  - إضافة `/api/auth/login`.
  - إضافة `/api/auth/logout`.
  - إضافة `/api/auth/forgot-password`.
  - إضافة `/api/auth/profile`.
- `src/components/AuthAndProfileView.tsx`
  - منع إنشاء جلسة وهمية عندما يكون تأكيد البريد مطلوبًا.
  - عرض رسالة مناسبة وإعادة المستخدم إلى شاشة تسجيل الدخول.
- `src/worker/auth-routes.test.ts`
  - اختبارات التسجيل، الأدوار الممنوعة، login، password recovery، وحالة تأكيد البريد.
- `CLAUDE_CODE_HANDOFF_AR.md`
  - هذا التقرير.

## الاختبارات المحلية

آخر النتائج قبل التسليم:

- `npm test`: 119 ناجحًا، 0 فشل، اختبار واحد متخطى.
- `npm run typecheck:worker`: ناجح.
- `npm run lint`: ناجح.
- `npm run build:worker`: ناجح مع dry-run لـWrangler.
- `git diff --check`: ناجح.

## Cloudflare staging

Frontend Pages:

- `https://84815b35.bazarooo-web-staging.pages.dev`

Worker API:

- `https://bazarooo-api-staging.abdodfifi02.workers.dev`

تم التحقق بعد آخر نشر من أن المسارات التالية تعيد HTTP 200:

- `/api/health`
- `/api/products`
- `/api/stores`
- `/api/bootstrap`

تم نشر إصلاح Authentication الخاص بتأكيد البريد إلى Worker staging فقط. آخر نشر مباشر موثق لإصلاح contract تأكيد البريد:

- Deployment ID: `d20413c61aa9400385e95562c5b9adda`

تم التأكد من النسخة المنشورة برمجيًا:

- الإصلاح `requires_email_confirmation` موجود.
- رسالة الخطأ القديمة `Supabase did not return a user id` غير موجودة.
- أسرار Worker الحالية محفوظة ولم يتم عرض قيمها.

## نتيجة اختبار Auth الحقيقي

- تم إثبات أن مفتاح Supabase المستخدم في Worker كان سبب `Invalid API key` وتم تصحيحه.
- تم إثبات أن Supabase Auth يقبل المفتاح الجديد مباشرة.
- التسجيل الحقيقي وصل إلى Supabase، ثم أصبح مرفوضًا بسبب `email rate limit exceeded` بعد كثرة حسابات staging التجريبية.
- لذلك يجب إعادة اختبار تسجيل حقيقي واحد بعد انتهاء نافذة Supabase rate limit.
- لا ينبغي اعتبار التسجيل end-to-end مكتملًا حتى ينجح ذلك الاختبار.

## ما لم يكتمل

- لم يتم merge إلى `main`.
- لم يتم نشر production أو تعديل DNS.
- لم يتم تنفيذ أي migration مدمرة.
- لم يتم تنفيذ أي تغيير إضافي على Supabase في عملية التسليم هذه.
- لم يتم تدوير service-role key عبر مسار Supabase الإداري؛ يجب تنفيذ rotation موثق قبل production ثم تحديث Worker secret واختبار الاتصال.
- لم تكتمل بعد اختبارات product/store writes، orders/inventory، seller/admin، wallet/payments/withdrawals، Safe Deal، R2 uploads، affiliate/subscriptions end-to-end على staging.
- لا تزال مطابقة مصدر Hono المحلي مع النسخة compact المنشورة تحتاج مراجعة/نشر مصدر موحد في milestone لاحق؛ النسخة الحالية المنشورة تحتوي مسارات auth وإصلاح تأكيد البريد وظيفيًا.

## قيود أمان مهمة

- لم يتم تضمين أي Supabase key أو service-role secret أو SESSION_SECRET في Git.
- قيم الاختبارات المحلية مثل `anon-key` و`service-key` وهمية فقط.
- لا تستخدم أسرارًا من ملفات المشروع عند إعداد Claude Code؛ استخدم مدير أسرار آمنًا أو secrets الخاصة بـCloudflare.
- لا تنفذ production deployment قبل نجاح اختبارات auth والعمليات الأساسية من البداية للنهاية.

## الخطوات المقترحة في Claude Code

1. تنفيذ `git status` والتحقق من commit التسليم والفرع.
2. تشغيل الاختبارات المحلية كاملة.
3. إعادة اختبار registration بحساب staging واحد بعد انتهاء rate limit.
4. اختبار login، `/api/auth/me`، `/api/me`، logout، profile update، forgot password، duplicate email، والأدوار الممنوعة.
5. توحيد نشر Worker من المصدر الموجود في Git بدل الاعتماد على compact patch.
6. تدوير service-role key من Supabase وتحديث Worker secret بأمان.
7. استكمال feature-by-feature integration tests على staging.
8. إنشاء PR عند اكتمال الاختبارات فقط، دون merge أو production deployment إلا بموافقة منفصلة.
