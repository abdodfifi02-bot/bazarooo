# تقرير فحص وإصلاح BAZAROOO — Cloudflare

## النتيجة
تم تجهيز إعدادات منفصلة لنشر واجهة BAZAROOO على Cloudflare Pages، لكن التطبيق الكامل **ليس جاهزاً للإنتاج** لأن الخادم الحالي Express يعتمد على تخزين JSON وملفات محلية، بينما Worker الموجود لا ينفذ إلا جزءاً صغيراً من API.

## ما تم فحصه
- React 19 + Vite 8 + TypeScript + Tailwind CSS v4 + PWA.
- خادم Express في `server.ts`، ويحتوي على عدد كبير من مسارات المتاجر والمنتجات والطلبات والإدارة والدفع والوسائط.
- Worker Hono في `worker/` ويحتوي حالياً على `/api/health` و`/api/me` فقط، ثم يعيد 404 لبقية API.
- تخزين JSON محلي في `src/server/store.ts`، وكتابة ملفات محلية في `src/server/mediaRoutes.ts` و`src/server/routes.ts`.
- 18 ملف migration في Supabase؛ لم يتم إثبات تطبيقها على قاعدة بيانات BAZAROOO مستقلة.

## التغييرات التي أُجريت
1. إضافة إعداد مستقل لـ Cloudflare Pages في `wrangler.pages.jsonc` مع مجلد إخراج `dist`.
2. إضافة أوامر npm منفصلة لبناء Pages ونشر staging للواجهة وWorker.
3. إضافة تعليمات `CLAUDE.md` تمنع لمس 1xPLAYERR أو إعادة استخدام قواعد بياناته وأسراره.
4. تحسين `src/lib/api.ts`: لم يعد يعتبر صفحة HTML التي قد يعيدها SPA fallback استجابة API ناجحة؛ بل يعطي خطأ واضحاً إذا كان API backend غير مربوط أو أعاد استجابة غير JSON.
5. إضافة تقرير فحص يوضح ما يمكن نشره وما يمنع الإطلاق الكامل.

## التحقق والاختبارات
- تم فحص سلامة أرشيف ZIP الأصلي بنجاح.
- تعذر إكمال `npm ci` في بيئة الفحص بسبب توقف تنزيل الاعتماديات من npm registry.
- لذلك لم يتم تشغيل الاختبارات أو TypeScript أو Vite build أو Wrangler dry-run بنجاح، ولا ندعي أنها نجحت.

## ما يلزم قبل النشر الكامل
1. اختيار استضافة API: إما إكمال نقل كل Express routes إلى Cloudflare Worker، أو استضافة Node/Express على خدمة تدعم الخادم الدائم مع إبقاء الواجهة على Cloudflare Pages.
2. ربط قاعدة Supabase مستقلة خاصة بـ BAZAROOO، ثم مراجعة وتطبيق migrations بعد تأكيد Project Reference.
3. استبدال التخزين المحلي JSON بقاعدة البيانات في الإنتاج.
4. نقل كل الملفات والوسائط الدائمة إلى R2 أو تخزين دائم آخر، مع حماية إثباتات الدفع.
5. إعداد متغير `VITE_API_BASE_URL` لعنوان API الحقيقي، وتهيئة OAuth وCORS والدفع.
6. تشغيل CI والاختبارات والبناء وWorker dry-run ثم اختبار staging.

## النشر والتأثير على المشاريع الأخرى
- لم يتم أي نشر على Cloudflare.
- لم يتم تغيير DNS أو Supabase أو أسرار أي حساب.
- لم يتم فتح أو تعديل أي مورد تابع لـ 1xPLAYERR.
