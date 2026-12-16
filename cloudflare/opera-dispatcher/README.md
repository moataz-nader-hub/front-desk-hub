# Front Desk Hub OPERA dispatch Worker

هذا Worker هو جسر ضيق للخدمة: يقبل فقط `POST /api/opera/dispatch` من أصل Hub المحدد، ويتحقق من Firebase ID token، ثم يرسل **الـ workflow والفرع ومدخلات OPERA الثابتة فقط**. لا يقبل اسم workflow أو branch أو URL أو account من المتصفح، ولا يملك endpoint لتشغيل OPERA أو الاتصال بحساب OPERA مباشرة. الاختبارات المحلية لا تتصل بـ GitHub أو Cloudflare أو Firebase أو OPERA؛ ناقل GitHub فيها وهمي بالكامل.

## الهوية والحواجز

- `aud` و`iss` و`alg=RS256` و`exp` و`iat` و`auth_time` تتحقق عبر `jose`، مع عمر أقصى **5 دقائق** لرمز ID وسماحية ساعة النظام 5 ثوانٍ. الواجهة تطلب `getIdToken(true)` عند الإطلاق.
- الهوية هي المطابقة الدقيقة لـ Firebase UID `xt8h1izNJuSTURcIwzxABw2EJfh2` والبريد `motaznader28@gmail.com` المضبوطين في `HUB_OWNER_UID` و`HUB_OWNER_EMAIL`. الـ UID هو مرساة الهوية الفريدة، ولا يُشترط `email_verified` لأن حساب Hub المكتشف يعيد هذه الخاصية `false`.
- CORS يطابق `HUB_ORIGIN` حرفيًا، ويقبل preflight لـ `POST` و`Authorization` فقط. لا تُعاد أخطاء GitHub أو أسراره للعميل.
- الطلب بلا body، والمسار/الطريقة/الـ origin خارج العقد مرفوضة.

## الحارس الذري المشترك

الإنتاج **لا يعمل stateless**: يجب أن يكون binding باسم `OPERA_LAUNCH_GUARD` مربوطًا بكلاس Durable Object واحد `OperaLaunchGuard`. الكلاس يستخدم SQLite، والـ Worker يطلب دائمًا الاسم الثابت `global`؛ لذلك تصل كل نسخ Worker إلى صف SQLite واحد لا إلى ذاكرة نسخة منفردة. عملية `INSERT ... ON CONFLICT ... RETURNING` ذرية وتسمح بإطلاق واحد فقط داخل نافذة cooldown مدتها **21 دقيقة**، وهي أطول من timeout سير العمل الحالي البالغ 20 دقيقة.

الحارس fail-closed: غياب binding أو فشل التخزين أو رد حارس غير قابل للتفسير يعيد `503` ولا يستدعي GitHub. لا توجد عملية release. بعد claim، تُستهلك النافذة في حالة النجاح، timeout، فشل الشبكة، أو رد GitHub `429` أو `409`؛ فالردود غير الواضحة لا يجوز أن تفتح باب retry مكرر. الطلب الذي يصل أثناء النافذة يعيد `409` محليًا (`cooldown`). وجود concurrency في GitHub Actions workflow وحده غير كافٍ، لذلك لا يعتمد هذا التصميم عليه.

إعداد `wrangler.jsonc` يتضمن migration `v1` مع `new_sqlite_classes: ["OperaLaunchGuard"]` وbinding المطلوب. لا يوجد dispatch حقيقي في الاختبارات ولا في هذا التغيير.

## الإلغاء (revocation) ونطاق cooldown

الـ cooldown عالمي لهذا الـ Worker/سير OPERA الثابت، وليس per-token أو per-user؛ لأن الهدف منع إطلاقين متوازيين أو retry مكرر لنفس العملية الثابتة. هذا ليس فحص إلغاء Firebase: التحقق من `auth_time` وصحة التوقيع لا يثبت أن جلسة المستخدم لم تُلغَ بعد إصدار ID token. يلزم لاحقًا verifier موثوق يتكامل مع Firebase Admin أو cutoff محفوظ مشترك، مع عدم ادعاء أن هذا العامل ينفذ revocation حاليًا.

نافذة 21 دقيقة تمنع الطلبات المتكررة عبر هذا العامل خلال تلك المدة فقط. لا تمنع تشغيل الـ workflow يدويًا من GitHub، ولا تمنع التداخل إذا ظل طلب سابق منتظرًا في طابور GitHub مدة طويلة. يعرض Hub تاريخ تحديث الحالة والنتيجة كلًا على حدة؛ التاريخ وحده لا يربط البيانات برقم تشغيل محدد.

## Offline validation

من هذا المجلد:

```sh
npm ci
npm test
npm run dry-run
```

`npm test` يستخدم مفتاح RSA مؤقتًا ومصطنعًا وموك GitHub وmocked SQLite فقط، ويختبر health، CORS، origin، body، UID، البريد، قبول `email_verified=false`، issuer/audience، الحقول الزمنية، أخطاء upstream، السر المفقود، guard unavailable، التزامن الذري، واحتفاظ القفل بعد `429` و`409`. لا يستدعي GitHub أو Cloudflare أو Firebase أو OPERA.

قبل أي نشر، يجب أن تتطابق قيم `HUB_OWNER_UID` و`HUB_OWNER_EMAIL` مع حساب Firebase المقصود. يبقى `GITHUB_ACTIONS_TOKEN` سرًا مشفرًا مطلوبًا، ولا يوضع في `vars` أو المصدر أو الحزمة. يُنشر Worker على الخطة المجانية بالحدود الافتراضية، دون إعداد `limits` المخصص الذي لا تقبله الخطة المجانية.
