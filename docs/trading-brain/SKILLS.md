# مهارات التداول ووكلاؤها

كل مهارة قاعدة أصلية قابلة للشرح تعيد {active, score, reason} حيث score في [-1,1]. المهارات لا تفتح صفقات ولا ترفع حجم اللوت فوق الإعداد أبداً؛ مهارات الحجم تصغر فقط.

| المهارة | الفكرة | وكيلها |
|---|---|---|
| TrendFollowingSkill | اتباع اتجاه مؤكد بالانحدار والبنية | SKILL_AGENT_TrendFollowingSkill |
| MeanReversionSkill | ارتداد عند تمدد النابض وz-score عالٍ | SKILL_AGENT_MeanReversionSkill |
| BreakoutSkill | كسر مؤكد بسرعة السعر | SKILL_AGENT_BreakoutSkill |
| MomentumScalpSkill | زخم قصير بطاقة حركية | SKILL_AGENT_MomentumScalpSkill |
| GridRecoverySkill | تعافي سلة خاسرة فقط عند تمدد ومجلس غير معارض | SKILL_AGENT_GridRecoverySkill |
| VolatilityGuardSkill | حارس تقلب يوقف أو يصغر | SKILL_AGENT_VolatilityGuardSkill |
| SessionTimingSkill | توقيت الجلسات النشطة | SKILL_AGENT_SessionTimingSkill |
| PositionSizingSkill | حجم مستهدف بالتقلب، تصغير فقط | SKILL_AGENT_PositionSizingSkill |
| TrailingLockSkill | تنبيه قفل ربح متتبع | SKILL_AGENT_TrailingLockSkill |

## التطوير المستمر الآمن
1. كل وكيل مهارة يسجل أصواته ونتائجها المحققة.
2. improvement.js يقيم الأداء بعد عينة كافية (30 نتيجة على الأقل) ويصنف: keep / watch / propose_disable_or_retune.
3. الاقتراحات بيانات فقط مع أدلة، وكلها requiresOwnerApproval ولا تطبق نفسها.
4. حدود صلبة لا تتجاوزها الاقتراحات: خسارة يومية وتراجع ومضاعف لوت.
5. أي تعديل معتمد يجرب ورقياً/تجريبياً أولاً ويقاس، قبل أي استخدام حقيقي.
لا تعلم ذاتي يغير مخاطر حية دون موافقة المالك.
