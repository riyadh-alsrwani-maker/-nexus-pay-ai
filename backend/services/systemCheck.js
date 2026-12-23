"use strict";

// The owner's "check the system" button. Every line comes from a live test or from the task log; nothing is assumed to work.
// States: ok (tested now or seen working), warn (needs the owner), fail (tested and broken), idle (ready, no proof yet).

const REUSE_MS = 20_000, WORKER_SILENCE_MS = 60_000;
const known = error => ["PublishError", "SupplierError"].includes(error?.constructor?.name);

function agentLine(agent, tasks, paused) {
    if (paused.includes(agent.id)) return { id: agent.id, state: "warn", text: "موقوف مؤقتًا" };
    const last = tasks.find(task => task.agent === agent.id && task.provider !== "simulation");
    if (!last) return { id: agent.id, state: "idle", text: "جاهز، ولم تُسجَّل له مهمة حديثة" };
    if (last.status === "failed") return { id: agent.id, state: "fail", text: "تعثّرت آخر مهمة", detail: last.error ?? null, at: last.updatedAt };
    if (last.status === "completed") return { id: agent.id, state: "ok", text: "أنهى آخر مهمة بنجاح", at: last.updatedAt };
    return { id: agent.id, state: "ok", text: last.status === "running" ? "يعمل الآن" : "مهمته في الانتظار", at: last.updatedAt };
}

function createSystemCheck({ agents, autopilot, publisher, supplier, database, clock = Date.now }) {
    let running = null, last = null;

    async function live(id, name, configured, missing, test) {
        if (!configured) return { id, name, state: "warn", text: missing };
        try { return { id, name, state: "ok", text: "متصل", ...await test() }; }
        catch (error) {
            if (!known(error)) console.error("System check failed: " + id);
            return { id, name, state: "fail", text: known(error) ? error.message : "تعذّر الفحص. حاول بعد قليل" };
        }
    }

    async function claude() {
        const { provider, used, limit } = agents.model();
        if (!provider) return { id: "claude", name: "Claude", state: "warn", text: "غير مربوط. الوكلاء لا يعملون بدونه" };
        if (provider !== "local" && used >= limit) return { id: "claude", name: "Claude", state: "fail", text: `بلغ الحد اليومي: ${used} من ${limit} طلبًا. يتجدد غدًا` };
        const result = await agents.probe(provider);
        const busy = result.status === 409, ok = result.status === 200;
        return { id: "claude", name: "Claude", state: ok ? "ok" : busy ? "warn" : "fail",
            text: (ok ? "أجاب الآن" : busy ? "فحص آخر يعمل الآن" : "لم يجب. تحقق من مفتاح Claude ورصيده في Railway") + (provider !== "local" ? ` · استُخدم اليوم ${Math.min(used + 1, limit)} من ${limit}` : "") };
    }

    function worker(status) {
        const age = clock() - Date.parse(status.worker.lastPollAt);
        const [state, text] = status.worker.status === "unconfigured" ? ["fail", "قائمة المهام غير مهيأة"] :
            status.worker.status === "paused" ? ["warn", "موقوفة. شغّل الوكلاء من «البث المباشر»"] :
            status.worker.status === "error" ? ["fail", "حدث خطأ في تنفيذ المهام"] :
            status.worker.status === "running" ? ["ok", "تنفّذ مهمة الآن"] :
            !(age < WORKER_SILENCE_MS) ? ["warn", "لم تبدأ بعد. أعد الفحص بعد دقيقة"] : ["ok", "تعمل وتنتظر المهام"];
        return { id: "worker", name: "قائمة مهام الوكلاء", state, text };
    }

    function selling(view) {
        const s = view.settings, line = (state, text) => ({ id: "autopilot", name: "البيع الآلي", state, text });
        if (view.running) return line("ok", "دورة بحث تعمل الآن");
        if (!s.enabled) return line("warn", "متوقف. اضغط «تفعيل النظام»");
        if (!s.autoSource && !view.catalogue.total) return line("warn", "مفعّل، لكن «المورد التلقائي» متوقف، فلا تصل منتجات");
        if (view.lastRun && !view.lastRun.ok) return line("fail", "تعثّرت آخر دورة: " + view.lastRun.message);
        if (view.lastRun?.supplierError) return line("fail", view.lastRun.supplierError);
        const counts = `منتجات المورد ${view.catalogue.total}، منها ${view.catalogue.sellable} ضمن هامشك`;
        return line("ok", (view.lastRun ? "اكتملت آخر دورة. " : "مفعّل. ") + counts);
    }

    async function check(owner) {
        const status = agents.status(owner), view = autopilot.view(owner);
        let base = { id: "database", name: "قاعدة البيانات", state: "ok", text: "تعمل" };
        try { database(); } catch { base = { ...base, state: "fail", text: "لا تستجيب" }; }
        const items = [base, worker(status), ...await Promise.all([
            claude(),
            live("cj", "المورد CJ", supplier.configured(), "ينتظر الربط: NEXUS_CJ_API_KEY", () => supplier.check({ countries: view.settings?.countries })),
            live("shopify", "Shopify", publisher.configured("shopify"), "ينتظر الربط: مفاتيح Shopify في Railway", () => publisher.check("shopify")),
            live("salla", "سلة", publisher.configured("salla"), "ينتظر الربط", () => publisher.check("salla"))
        ]), selling(view)];
        const list = status.registry.map(agent => agentLine(agent, status.tasks, status.pausedAgents));
        const count = state => list.filter(agent => agent.state === state).length;
        return { at: new Date(clock()).toISOString(), items, agents: list,
            totals: { agents: list.length, ok: count("ok"), idle: count("idle"), warn: count("warn"), fail: count("fail") } };
    }

    return {
        // One test at a time, and a second tap within seconds gets the same answer: each run costs one model request.
        run(owner) {
            if (last?.owner === owner && clock() - Date.parse(last.report.at) < REUSE_MS) return Promise.resolve(last.report);
            if (running?.owner === owner) return running.job;
            const job = check(owner).then(report => { last = { owner, report }; return report; }).finally(() => { running = null; });
            running = { owner, job };
            return job;
        }
    };
}

module.exports = { createSystemCheck };
