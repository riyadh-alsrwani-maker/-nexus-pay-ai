# التشغيل اليومي

- صباحاً: تقرير يومي من `GET /api/owner/miracle-system/daily-report`.
- حالة الهرم كاملة: `GET /api/owner/miracle-system/status`، والمخطط التنظيمي: `/org-chart`.
- مهام: `POST /tasks`، محاسبة: `POST /accounting/record` و`GET /accounting/report`.
- مراقبة: `POST /monitoring/observe` بمؤشر وعتبة تنبيه.
- كل المسارات مالك فقط عبر `ownerAuth`، وربطها سطر واحد في `server.js`.
- النظام Dry-run/ورقي؛ تفعيل أي تنفيذ حقيقي قرار مالك منفصل بعد اختبار ومراجعة.
