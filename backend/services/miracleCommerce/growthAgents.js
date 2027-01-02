"use strict";
// Growth agents: propose improvements; sensitive actions need owner approval.
// No income guarantees, no misleading claims, email only to opted-in users.
const AGENTS = [
  { id:"product_optimizer", name:"محسّن المنتجات", sensitive:false },
  { id:"pricing", name:"وكيل الأسعار والعروض", sensitive:true },
  { id:"marketing_content", name:"وكيل التسويق والمحتوى", sensitive:true },
  { id:"cart_recovery", name:"استرداد السلال المتروكة", sensitive:true },
  { id:"email_optin", name:"إيميل المشتركين", sensitive:true },
  { id:"analytics", name:"وكيل التحليلات", sensitive:false },
];
function createGrowthAgents() {
  const proposals = []; let seq=0;
  return {
    agents: AGENTS,
    propose(agentId, title, rationale, { ownerApproved=false }={}) {
      const agent = AGENTS.find(a=>a.id===agentId);
      if (!agent) return { ok:false, reason:"unknown_agent" };
      if (/ضمان|مضمون|ربح أكيد|guaranteed/i.test(title+" "+rationale))
        return { ok:false, reason:"misleading_claim_blocked" };
      const p = { id:`GR-${++seq}`, agentId, title, rationale, sensitive:agent.sensitive,
        status: agent.sensitive && !ownerApproved ? "awaiting_owner_approval" : "ready_dry_run",
        executed:false, at:new Date().toISOString() };
      proposals.push(p); return { ok:true, proposal:p };
    },
    dailyPlan(snapshot={}) {
      const plan=[];
      if (!snapshot.todayOrders) plan.push(this.propose("analytics","فحص قمع المبيعات","لا طلبات اليوم: مراجعة زيارات وصفحات المنتجات"));
      if (snapshot.avgOrderSar && snapshot.avgOrderSar<150)
        plan.push(this.propose("pricing","حزمة منتجات لرفع متوسط الطلب","متوسط الطلب منخفض؛ اقتراح Bundle بخصم محدود"));
      plan.push(this.propose("marketing_content","محتوى قصصي يومي","حلقة قصيرة أصلية تروّج منتجاً واحداً دون وعود دخل"));
      plan.push(this.propose("cart_recovery","رسالة سلة متروكة للمشتركين","لمن وافق على التواصل فقط وبحد معدل محافظ"));
      return plan.filter(x=>x.ok).map(x=>x.proposal);
    },
    list: ()=>[...proposals],
  };
}
const LAUNCH_PLAN = {
  days30:"ربط متجر واحد فعلياً، نشر 3 منتجات رقمية، محتوى يومي أصلي، قياس زيارات وتحويل",
  days60:"إضافة المنصة الثانية، عروض حزم، استرداد سلال للمشتركين، تحسين صفحات بناءً على البيانات",
  days90:"المنصة الثالثة، اشتراك شهري، شراكات/عمولات مفصح عنها، مراجعة ربحية حقيقية من المحاسبة",
  note:"خطة إطلاق واقعية دون ضمان دخل أو أرقام مشابهة للفيديو",
};
module.exports = { createGrowthAgents, AGENTS, LAUNCH_PLAN };
