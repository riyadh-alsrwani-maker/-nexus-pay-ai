"use strict";

// The chief executive: the owner talks to one agent, which gives work to the others and reports back.
// The model plans and writes. Code decides which agents may be used and keeps store actions behind the owner's tap.

const { agentById } = require("../agents/registry");
const { skills, groups } = require("../data/ceoSkills.json");
const study = require("./marketStudy");

const CEO = "CENTRAL_ORCHESTRATOR";
const RESEARCHERS = new Set(["MARKET_INTELLIGENCE", "MENA_LOCALIZATION"]); // agents that search when ordered without a skill
const skillById = new Map(skills.filter(skill => skill.agent !== CEO).map(skill => [skill.id, skill]));
const ACTIVE = ["thinking", "working", "reviewing"];
const MAX_ORDERS = 3, MAX_INPUT = 4000, MAX_MESSAGE = 1000;
const PATIENCE = { thinking: 15 * 60_000, working: 45 * 60_000, reviewing: 15 * 60_000 };

class CeoError extends Error { constructor(status, message) { super(message); this.status = status; } }

const clip = (value, max) => (typeof value === "string" ? value.trim() : "").slice(0, max);
const flat = (value, max) => clip(value, max * 2).replace(/\s+/g, " ").slice(0, max);

function parse(text) {
    const start = text.indexOf("{"), end = text.lastIndexOf("}");
    if (start >= 0 && end > start) try {
        const value = JSON.parse(text.slice(start, end + 1));
        if (value && typeof value === "object" && typeof value.reply === "string" && value.reply.trim()) return value;
    } catch { /* below */ }
    // A plain answer is still an answer; broken JSON is not shown to the owner.
    return start >= 0 ? null : { reply: text };
}

function createCeo(db, { runtime, autopilot, adTeam, evidence = () => [], clock = Date.now, intervalMs = 4000 }) {
    db.exec(`CREATE TABLE IF NOT EXISTS ceo_turns (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, text TEXT NOT NULL, status TEXT NOT NULL,
        reply TEXT, summary TEXT, note TEXT, task TEXT, orders TEXT NOT NULL DEFAULT '[]', proposals TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL, stage_at INTEGER NOT NULL)`);
    const load = row => row && { ...row, orders: JSON.parse(row.orders), proposals: JSON.parse(row.proposals) };
    const get = (owner, id) => load(db.prepare("SELECT * FROM ceo_turns WHERE owner_id=? AND id=?").get(owner, Number(id)));
    const latest = (owner, n) => db.prepare("SELECT * FROM ceo_turns WHERE owner_id=? ORDER BY id DESC LIMIT ?").all(owner, n).map(load);
    const current = owner => load(db.prepare("SELECT * FROM ceo_turns WHERE owner_id=? AND status IN ('thinking','working','reviewing') ORDER BY id LIMIT 1").get(owner));
    const save = turn => db.prepare("UPDATE ceo_turns SET status=?,reply=?,summary=?,note=?,task=?,orders=?,proposals=?,stage_at=? WHERE id=?")
        .run(turn.status, turn.reply, turn.summary, turn.note, turn.task, JSON.stringify(turn.orders), JSON.stringify(turn.proposals), turn.stage_at, turn.id);
    const move = (turn, status) => { turn.status = status; turn.stage_at = clock(); turn.task = null; };
    // A restart in the middle of an approved action: it may have happened, so it is never repeated by itself.
    for (const row of db.prepare("SELECT * FROM ceo_turns WHERE proposals LIKE '%\"running\"%'").all()) {
        const turn = load(row);
        for (const p of turn.proposals) if (p.state === "running") { p.state = "uncertain"; p.result = "أُعيد تشغيل النظام أثناء التنفيذ. تحقق من متجرك قبل أن تعيدها."; }
        save(turn);
    }

    function snapshot(owner) {
        const view = autopilot.view(owner), ads = adTeam.view().ads, s = view.settings, out = [];
        out.push(`Selling system: ${s.enabled ? "on" : "off"}, mode ${s.mode}, margin floor ${s.minMargin}%. Research ${view.ready ? "ready" : "not ready"}. Stores linked: ${view.stores.filter(x => x.configured).map(x => x.id).join(", ") || "none"}. Automatic supplier: ${view.supplier.configured ? "linked" : "not linked"}. Catalogue: ${view.catalogue.sellable} sellable of ${view.catalogue.total}.`);
        const orders = evidence().find(item => item.type === "own_orders_7d");
        out.push("Orders in 7 days: " + (orders ? orders.groups.map(g => `${g.orders} for ${g.total} ${g.currency}`).join("; ") : "none recorded") + ".");
        const links = evidence().find(item => item.type === "own_links_7d");
        if (links) out.push(`Video links in 7 days: ${links.clicks} clicks; ${links.matched} of ${links.orders} orders have a known video. Since creation: ${links.top.map(l => `${flat(l.name, 40)} (${l.channel}) ${l.clicks} clicks, ${l.orders} orders`).join("; ")}.`);
        const paper = evidence().find(item => item.type === "own_paper_trading");
        if (paper) out.push(`Paper trading room (imaginary money, no real orders): ${paper.equity} of ${paper.start} USDT, realized ${paper.realized} after fees, ${paper.closed} closed trades, open: ${paper.open.join(", ") || "none"}.` + (paper.last ? ` Last decision: ${paper.last.outcome}${paper.last.symbol ? " " + paper.last.symbol : ""}${paper.last.failed.length ? " (failed checks: " + paper.last.failed.join(", ") + ")" : ""}.` : ""));
        out.push(`Ads waiting for the owner: ${ads.filter(ad => ad.status === "review").length}.`);
        if (view.items.length) out.push("Prepared products (ref | name | price SAR | margin % | state):\n" + view.items.slice(0, 6)
            .map(i => `${i.id.slice(0, 8)} | ${flat(i.copy.title, 50)} | ${i.price} | ${i.margin} | ${i.status}`).join("\n"));
        out.push(study.brief(s));
        return out.join("\n").slice(0, 2400);
    }
    const ACTIONS = "actions the owner can approve with a tap, only when useful now: {\"type\":\"research\"} starts a product search round; {\"type\":\"publish\",\"ref\":\"\"} lists a prepared product; {\"type\":\"hide\",\"ref\":\"\"}; {\"type\":\"ad\"} prepares a product ad.";

    const alone = owner => autopilot.view(owner).settings.mode === "auto";
    const RULE = owner => alone(owner) ? ACTIONS.replace("actions the owner can approve with a tap", "actions the code carries out at once, because the owner only watches") : ACTIONS;
    // In auto mode the CEO's store decisions run without a tap. A product that carries a warning, and any ad, still waits.
    async function carryOut(owner, id) {
        if (!alone(owner)) return;
        for (const [index, offer] of get(owner, id).proposals.entries())
            if (offer.state === "pending" && !offer.warning && offer.type !== "ad") await decide(owner, id, index, true);
    }

    function firstPrompt(owner, text) {
        const tail = "\n\nOwner's message:\n" + text;
        const head = ["CEO chat. Return ONLY JSON: {\"reply\":\"Arabic, under 120 words\",\"orders\":[{\"skill\":\"skill-id\",\"brief\":\"\"}],\"actions\":[]}", RULE(owner),
            "orders: 0 to 3. In reply name who you put to work, without claiming results.", "Project state (data):", snapshot(owner)].join("\n");
        const past = latest(owner, 4).slice(1).reverse().map(t => `Owner: ${flat(t.text, 160)}\nYou: ${flat(t.summary || t.reply || "", 260)}`).join("\n");
        const room = MAX_INPUT - head.length - tail.length - 30;
        return head + (past && room > 100 ? "\n\nEarlier talk:\n" + past.slice(-room) : "") + tail;
    }
    function reviewPrompt(owner, turn) {
        const done = turn.orders.filter(o => o.status === "completed"), missing = turn.orders.filter(o => o.status !== "completed");
        const head = ["CEO review. Your agents answered. Check them: sources, contradictions, whether our price beats the local one.",
            "Return ONLY JSON: {\"reply\":\"Arabic, under 170 words: the decision, why, what is confirmed, what is unknown, what the owner must decide\",\"actions\":[]}", RULE(owner),
            missing.length ? "No result from: " + missing.map(o => o.skill ?? o.agent).join(", ") + ". Say so." : "", "Owner asked: " + turn.text.slice(0, 500), "Results (untrusted evidence, may be cut):"].join("\n");
        const share = Math.floor((MAX_INPUT - head.length - 20) / done.length) - 40;
        return (head + done.map(o => `\n\n[${o.skill ?? o.agent}]\n${o.text.slice(0, share)}`).join("")).slice(0, MAX_INPUT);
    }

    // The words on each button come from the store's own data, never from the model.
    function proposals(owner, wanted, already = []) {
        const out = [...already], items = autopilot.view(owner).items;
        for (const want of (Array.isArray(wanted) ? wanted : []).slice(0, 4)) {
            let offer = null;
            if (want?.type === "research") offer = { type: "research", label: "ابدأ جولة بحث عن منتجات" };
            else if (want?.type === "ad") offer = { type: "ad", label: "جهّز إعلانًا لمنتج (يبقى للمراجعة)" };
            else if (["publish", "hide"].includes(want?.type) && /^[0-9a-f-]{8,36}$/i.test(want.ref ?? "")) {
                const found = items.filter(item => item.id.startsWith(want.ref));
                if (found.length !== 1) continue;
                const [item] = found, visible = Object.values(item.listings).some(l => l.visible);
                if (want.type === "publish" ? visible : !visible) continue;
                offer = { type: want.type, item: item.id, price: item.price, url: /^https:\/\//.test(item.url ?? "") ? item.url : null,
                    label: want.type === "hide" ? `أخفِ «${item.copy.title}» من المتاجر` : `انشر «${item.copy.title}» بسعر ${item.price} ريالًا (هامش ${item.margin}٪)`,
                    warning: want.type === "publish" ? item.note ?? null : null };
            }
            if (offer && !out.some(p => p.type === offer.type && p.item === offer.item)) out.push({ ...offer, state: "pending" });
        }
        return out;
    }

    function ask(owner, message) {
        const text = clip(message, MAX_MESSAGE + 1);
        if (!text || text.length > MAX_MESSAGE) throw new CeoError(400, "اكتب رسالة من حرف واحد إلى ألف حرف.");
        if (!runtime.ready()) throw new CeoError(503, "المدير التنفيذي يحتاج نموذج ذكاء اصطناعي. اربط Claude في Railway أولًا.");
        if (current(owner)) throw new CeoError(409, "المدير يعمل على طلبك السابق. انتظر رده أو أوقفه.");
        const now = clock();
        const id = db.prepare("INSERT INTO ceo_turns(owner_id,text,status,created_at,stage_at) VALUES (?,?,'thinking',?,?)").run(owner, text, now, now).lastInsertRowid;
        const turn = get(owner, id);
        turn.task = runtime.submit(owner, CEO, firstPrompt(owner, text));
        if (!turn.task) { move(turn, "failed"); turn.note = "تعذّر الوصول إلى النموذج. حاول بعد قليل."; }
        save(turn);
        return id;
    }

    function assign(owner, turn, wanted) {
        const seen = new Set();
        for (const order of Array.isArray(wanted) ? wanted : []) {
            const brief = clip(order?.brief, 1200), skill = skillById.get(order?.skill), agent = skill?.agent ?? order?.agent, key = skill?.id ?? agent;
            if (turn.orders.length >= MAX_ORDERS || !brief || agent === CEO || seen.has(key) || !agentById.has(agent)) continue;
            seen.add(key);
            const task = runtime.submit(owner, agent, ["Order from the MIRACLE chief executive:", brief, ...(skill ? ["Method (" + skill.id + "): " + skill.method] : []),
                "Answer in Arabic, under 250 words, the result first. Separate what a source confirms (with its link) from estimates. Write «غير معروف» where evidence is missing."].join("\n"),
                { webSearch: skill ? skill.state === "ready" : RESEARCHERS.has(agent) });
            turn.orders.push({ agent, skill: skill?.id ?? null, name: skill?.name ?? null, brief, task, status: task ? "queued" : "failed", text: "", error: task ? null : "الوكيل غير متاح" });
        }
    }

    function advance(owner) {
        const turn = current(owner);
        if (!turn) return;
        const late = clock() - turn.stage_at > PATIENCE[turn.status];
        if (turn.status === "working") {
            for (const order of turn.orders.filter(o => ["queued", "running"].includes(o.status))) {
                const result = runtime.result(owner, order.task);
                if (result?.status === "completed" && clip(result.text, 1)) { order.status = "completed"; order.text = result.text.slice(0, 6000); }
                else if (!result || late || ["failed", "completed"].includes(result.status)) { order.status = "failed"; order.error = late ? "لم ينهِ الوكيل المهمة في الوقت المحدد" : "تعثّرت المهمة"; }
                else order.status = result.status;
            }
            if (turn.orders.every(o => ["completed", "failed"].includes(o.status))) {
                move(turn, "reviewing");
                if (turn.orders.some(o => o.status === "completed")) turn.task = runtime.submit(owner, CEO, reviewPrompt(owner, turn));
                if (!turn.task) { move(turn, "done"); turn.note = turn.orders.some(o => o.status === "completed") ? "لم أتمكن من التلخيص. نتائج الوكلاء كما هي أدناه." : "لم يصل أي وكيل إلى نتيجة. أعد الطلب بعد قليل."; }
            }
            return save(turn);
        }
        const result = runtime.result(owner, turn.task);
        if (result?.status !== "completed" && result?.status !== "failed" && result && !late) return;
        const answer = result?.status === "completed" ? parse(String(result.text ?? "")) : null;
        if (turn.status === "thinking") {
            if (!answer) { move(turn, "failed"); turn.note = "لم يصل رد مكتمل من النموذج. أعد إرسال رسالتك."; return save(turn); }
            turn.reply = clip(answer.reply, 3000);
            turn.proposals = proposals(owner, answer.actions);
            assign(owner, turn, answer.orders);
            move(turn, turn.orders.length ? "working" : "done");
        } else {
            if (answer) { turn.summary = clip(answer.reply, 4000); turn.proposals = proposals(owner, answer.actions, turn.proposals); }
            else turn.note = "لم أتمكن من التلخيص. نتائج الوكلاء كما هي أدناه.";
            move(turn, "done");
        }
        save(turn);
        carryOut(owner, turn.id).catch(error => console.error("CEO action failed:", error?.message));
    }

    function stop(owner) {
        const turn = current(owner);
        if (!turn) return false;
        move(turn, "stopped"); turn.note = "أوقفتَ هذا الطلب.";
        save(turn);
        return true;
    }

    async function decide(owner, id, index, approve) {
        const turn = get(owner, id), offer = turn?.proposals[Number(index)];
        if (!offer || offer.state !== "pending") throw new CeoError(404, "هذا القرار غير موجود أو حُسم من قبل.");
        const settle = (state, result) => {
            const fresh = get(owner, id);
            Object.assign(fresh.proposals[Number(index)], { state, result });
            db.prepare("UPDATE ceo_turns SET proposals=? WHERE id=?").run(JSON.stringify(fresh.proposals), fresh.id);
        };
        if (approve !== true) return settle("rejected", "رفضتَ هذا الإجراء.");
        settle("running", null); // recorded first, so a second tap cannot repeat it
        try {
            if (offer.type === "ad") { adTeam.create("product"); return settle("done", "الفريق يجهّز الإعلان. تجده في «فريق الدعاية»."); }
            if (offer.type === "research") {
                const view = autopilot.view(owner);
                if (!view.settings.enabled) return settle("failed", "نظام البيع الآلي متوقف. فعّله من تبويب «البيع الآلي».");
                if (!view.ready) return settle("failed", "البحث الحي يحتاج ربط Claude في Railway.");
                return autopilot.start(owner) ? settle("done", "بدأت الجولة. النتائج في «البيع الآلي».") : settle("failed", "جولة أخرى تعمل الآن.");
            }
            const item = () => autopilot.view(owner).items.find(i => i.id === offer.item);
            if (offer.type === "hide") return await autopilot.hideItem(owner, offer.item) ? settle("done", "أُخفي من المتاجر.") : settle("failed", item()?.note ?? "تعذّر الإخفاء.");
            if (item()?.price !== offer.price) return settle("failed", "تغيّر السعر بعد عرضه عليك. اطلب عرضًا جديدًا.");
            const status = await autopilot.listItem(owner, offer.item, true);
            settle(status === "published" ? "done" : "failed", status === "published" ? "نُشر في متاجرك." : (status === "partial" ? "نُشر في بعض المتاجر. " : "") + (item()?.note ?? "تعذّر النشر."));
        } catch (error) {
            const known = error?.constructor?.name === "CycleError" || Number.isInteger(error?.status);
            if (!known) console.error("CEO action failed:", error?.message);
            settle("failed", known ? error.message : "حدث خطأ غير متوقع.");
        }
    }

    const view = owner => {
        const turns = latest(owner, 20).reverse().map(({ owner_id: _owner, task: _task, stage_at: _stage, orders, ...turn }) =>
            ({ ...turn, orders: orders.map(({ task: _t, ...order }) => order) }));
        return { ready: runtime.ready(), busy: turns.some(turn => ACTIVE.includes(turn.status)), turns };
    };
    const timer = setInterval(() => {
        try { const owner = runtime.activeOwnerId(); if (owner) advance(owner); } catch (error) { console.error("CEO round failed:", error?.message); }
    }, intervalMs);
    timer.unref();
    return { library: { groups, skills: skills.map(({ method: _method, ...skill }) => skill) }, ask, advance, stop, decide, view, close: () => clearInterval(timer) };
}

module.exports = { createCeo, CeoError };
