"use strict";

// Buys each paid Shopify order from CJ with the owner's CJ wallet, then sends the tracking number to the store. Off until the owner turns it on.
// CJ's own record decides what happened: it is read again before every step, so a restart or a lost answer never pays twice.
// No customer name, phone or address is stored here; they are read from Shopify when needed and passed to CJ only.

const rules = require("./profitRules");
const { NAME, SupplierError } = require("./cjSupplier");
const { PublishError } = require("./storePublisher");

const USD_TO_SAR = 3.75, MINUTE = 60_000;
const DEFAULTS = Object.freeze({ enabled: false, perOrder: 150, perDay: 500 });
class Wait extends Error {} // a reason the owner can read; the order is looked at again later
class Closed extends Error {}
const STAGE = { CREATED: "أُنشئ ولم يدخل السلة", IN_CART: "في السلة", UNPAID: "ينتظر الدفع", CANCELLED: "ملغى", TRASH: "محذوف" };
const stage = status => STAGE[status] ?? "غير معروفة";

function createAutoBuyer(db, { supplier, publisher, owner: activeOwner, selling, clock = Date.now, intervalMs = 3 * MINUTE }) {
    db.exec(`CREATE TABLE IF NOT EXISTS purchase_settings (owner_id INTEGER PRIMARY KEY, state TEXT NOT NULL, since TEXT, rehearsal TEXT);
        CREATE TABLE IF NOT EXISTS supplier_orders (id TEXT PRIMARY KEY, owner_id INTEGER NOT NULL, name TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('open','paying','paid','shipped','closed')),
            cj_id TEXT, amount REAL NOT NULL DEFAULT 0, spent_day TEXT, note TEXT, next_at INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);`);
    const cj = supplier.orders, iso = () => new Date(clock()).toISOString();
    const today = () => new Date(clock() + 3 * 3_600_000).toISOString().slice(0, 10); // Riyadh day
    const row = owner => db.prepare("SELECT * FROM purchase_settings WHERE owner_id=?").get(owner);
    const settings = owner => ({ ...DEFAULTS, ...JSON.parse(row(owner)?.state ?? "{}") });
    const get = id => db.prepare("SELECT * FROM supplier_orders WHERE id=?").get(id);
    const set = (id, change) => { const next = { ...get(id), ...change }; db.prepare("UPDATE supplier_orders SET status=?, cj_id=?, amount=?, spent_day=?, note=?, next_at=?, updated_at=? WHERE id=?").run(next.status, next.cj_id, next.amount, next.spent_day, next.note, next.next_at, iso(), id); };
    const spentToday = (owner, except) => db.prepare("SELECT COALESCE(SUM(amount),0) n FROM supplier_orders WHERE owner_id=? AND spent_day=? AND id<>?").get(owner, today(), except).n;
    const known = db.prepare("SELECT origin FROM supplier_products WHERE owner_id=? AND sku=? AND supplier=?");
    const ours = (owner, order) => order.lines.filter(line => line.physical && line.quantity > 0 && line.sku && known.get(owner, line.sku, NAME)).map(line => ({ ...line, origin: known.get(owner, line.sku, NAME).origin }));
    const sar = usd => Math.ceil(usd * USD_TO_SAR * 100 - 1e-6) / 100;
    let busy = null, closed = false, problem = null;

    // What must be true of the store's order at the moment we buy.
    function check(owner, order) {
        if (!order || order.cancelled || ["REFUNDED", "VOIDED"].includes(order.financial)) throw new Closed("أُلغي الطلب أو أُعيد مبلغه قبل الشراء.");
        if (order.fulfillment === "FULFILLED") throw new Closed("شُحن الطلب يدويًا قبل الشراء الآلي.");
        if (order.financial !== "PAID") throw new Wait("الطلب غير مدفوع بالكامل.");
        if (["CANCEL", "INVESTIGATE"].includes(order.risk)) throw new Wait("Shopify يشتبه في احتيال. راجع الطلب قبل شرائه.");
        if (order.currency !== "SAR") throw new Wait("عملة الطلب ليست الريال.");
        const lines = ours(owner, order), a = order.address, origin = lines[0]?.origin;
        if (!lines.length) throw new Wait("لا توجد في الطلب منتجات من CJ.");
        if (lines.some(line => line.origin !== origin)) throw new Wait("منتجات الطلب من مستودعين مختلفين. اشترها يدويًا.");
        if (!a?.name || !a.address1 || !a.city || !a.country) throw new Wait("عنوان العميل ناقص.");
        if (!a.phone) throw new Wait("رقم جوال العميل ناقص.");
        if (!rules.lanes(selling(owner)).find(lane => lane.origin === origin)?.countries.includes(a.country)) throw new Wait("بلد العميل ليس ضمن الدول المفتوحة.");
        return { lines, origin };
    }

    // Moves an unpaid CJ order to the point where only the payment is missing.
    async function ready(cjId) {
        let order = await cj.find(cjId);
        for (const [from, step] of [["CREATED", cj.toCart], ["IN_CART", cj.confirm]]) if (order.status === from) { await step(cjId); order = await cj.find(cjId); }
        return order;
    }

    async function buy(owner, item) {
        if (item.cj_id) {
            const seen = await cj.find(item.cj_id);
            if (cj.PAID.has(seen.status)) return set(item.id, { status: "paid", note: null, next_at: clock() + 60 * MINUTE, ...(item.amount ? {} : { amount: sar(seen.amount), spent_day: today() }) });
            if (cj.GONE.has(seen.status)) throw new Closed("أُلغي الطلب عند المورد.");
        }
        if (!settings(owner).enabled) return;
        const order = await publisher.getOrder(item.id), { lines, origin } = check(owner, order);
        let cjId = item.cj_id;
        if (!cjId) {
            const { products, method } = await cj.quote(lines, { origin, country: order.address.country, zip: order.address.zip, maxShipDays: selling(owner).maxShipDays });
            cjId = await cj.create({ number: "MIRACLE-" + item.id.split("/").at(-1), address: order.address, countryName: rules.COUNTRIES[order.address.country], origin, method, products, email: order.email });
            set(item.id, { cj_id: cjId });
        }
        const placed = await ready(cjId);
        if (placed.status !== "UNPAID" || !placed.shipment) throw new Wait("الطلب عند المورد في حالة غير متوقعة (" + stage(placed.status) + ").");
        const bill = await cj.bill(placed.shipment), amount = sar(bill.usd), wallet = await cj.balance();
        // The customer may have cancelled while CJ was preparing the bill.
        const latest = await publisher.getOrder(item.id); check(owner, latest);
        const limits = settings(owner);
        if (!limits.enabled) return;
        if (bill.orders > 1) throw new Wait("فاتورة CJ تضم طلبات أخرى. ادفعها من حسابك في CJ.");
        if (amount > limits.perOrder) throw new Wait(`التكلفة ${amount} ريالًا أعلى من حد الطلب (${limits.perOrder}).`);
        if (amount >= latest.total) throw new Wait(`الشراء خسارة: التكلفة ${amount} ريالًا والعميل دفع ${latest.total}.`);
        if (spentToday(owner, item.id) + amount > limits.perDay) throw new Wait(`اكتمل الحد اليومي (${limits.perDay} ريالًا).`);
        if (wallet < bill.usd) throw new Wait(`رصيد CJ لا يكفي: المطلوب ${bill.usd}$ والمتاح ${wallet}$.`);
        // Written before the payment, so a crash right after it still counts the money.
        set(item.id, { status: "paying", amount, spent_day: today(), note: "أُرسل الدفع، وننتظر تأكيد المورد.", next_at: clock() + 15 * MINUTE });
        try { await cj.pay(placed.shipment, bill.payId); }
        catch (error) {
            if (error.uncertain) return;
            const after = await cj.find(cjId).catch(() => null);
            if (!after) return;
            if (!cj.PAID.has(after.status)) { set(item.id, { status: "open", amount: 0, spent_day: null }); throw error; }
        }
        set(item.id, { status: "paid", note: null, next_at: clock() + 60 * MINUTE });
    }

    async function follow(owner, item) {
        const seen = await cj.find(item.cj_id);
        if (cj.GONE.has(seen.status)) throw new Closed("أُلغي الطلب عند المورد بعد الدفع. راجع رصيدك في CJ وتواصل مع العميل.");
        if (!["SHIPPED", "DELIVERED"].includes(seen.status) || !seen.tracking) return set(item.id, { next_at: clock() + 60 * MINUTE });
        await publisher.fulfil(item.id, ours(owner, await publisher.getOrder(item.id) ?? { lines: [] }).map(line => line.sku), seen.tracking);
        set(item.id, { status: "shipped", note: null });
    }

    async function round() {
        const owner = activeOwner();
        if (!owner || !cj || !supplier.configured() || !publisher.configured("shopify")) return;
        const { enabled } = settings(owner), since = row(owner)?.since;
        problem = null;
        if (enabled) try {
            for (const order of await publisher.paidOrders(since)) if (!order.test && order.createdAt >= since && ours(owner, order).length)
                db.prepare("INSERT OR IGNORE INTO supplier_orders(id,owner_id,name,status,created_at,updated_at) VALUES (?,?,?,'open',?,?)").run(order.id, owner, order.name, order.createdAt, iso());
        } catch (error) { if (!(error instanceof PublishError)) throw error; problem = error.message; }
        for (const { id } of db.prepare("SELECT id FROM supplier_orders WHERE owner_id=? AND status IN ('open','paying','paid') AND next_at<=? ORDER BY created_at").all(owner, clock())) {
            if (closed) return;
            const item = get(id);
            if (item.status === "open" && !settings(owner).enabled) continue;
            try { await (item.status === "paid" ? follow : buy)(owner, item); }
            catch (error) {
                if (error instanceof Closed) { set(id, { status: "closed", note: error.message, ...(item.status === "paid" ? {} : { amount: 0, spent_day: null }) }); continue; }
                const expected = error instanceof Wait || error instanceof SupplierError || error instanceof PublishError;
                if (!expected) console.error("Automatic purchase failed:", error?.message);
                set(id, { note: expected ? error.message : "حدث خطأ غير متوقع. نعيد المحاولة.", next_at: clock() + (error instanceof Wait ? 60 : 15) * MINUTE });
            }
        }
    }
    // CJ handles one cart or payment request per account at a time, so rounds and rehearsals never overlap.
    const alone = work => { if (closed || busy) return busy ?? Promise.resolve(); busy = work().finally(() => { busy = null; }); return busy; };
    const tick = () => alone(round);

    // The whole path with CJ's sandbox flag: no charge, no parcel. It stops before paying unless CJ itself says the order is a sandbox one.
    const rehearse = owner => alone(async () => {
        const save = result => db.prepare("INSERT INTO purchase_settings(owner_id,state,rehearsal) VALUES (?,'{}',?) ON CONFLICT(owner_id) DO UPDATE SET rehearsal=excluded.rehearsal").run(owner, JSON.stringify({ at: iso(), ...result }));
        try {
            const s = selling(owner), country = rules.lanes(s).find(lane => lane.origin === "CN")?.countries[0], product = db.prepare("SELECT sku, name FROM supplier_products WHERE owner_id=? AND supplier=? AND origin='CN' LIMIT 1").get(owner, NAME);
            if (!product || !country) throw new Wait("لا يوجد منتج من CJ للتجربة بعد. شغّل دورة بحث أولًا.");
            const { products, method } = await cj.quote([{ sku: product.sku, quantity: 1 }], { origin: "CN", country, maxShipDays: s.maxShipDays });
            const id = await cj.create({ number: "MIRACLE-TEST-" + clock(), sandbox: true, countryName: rules.COUNTRIES[country], origin: "CN", method, products,
                address: { name: "MIRACLE Test", address1: "Test Street 1", city: rules.COUNTRIES[country], zip: "12345", country, phone: "0500000000" } });
            const placed = await ready(id);
            if (!placed.sandbox) throw new Wait("لم يعتبر CJ الطلب تجريبيًا، فتوقفنا قبل الدفع.");
            if (placed.status !== "UNPAID" || !placed.shipment) throw new Wait("توقف الطلب التجريبي عند الحالة: " + stage(placed.status) + ".");
            const bill = await cj.bill(placed.shipment); if (bill.orders > 1) throw new Wait("فاتورة التجربة تضم طلبات أخرى، فتوقفنا قبل الدفع.");
            await cj.pay(placed.shipment, bill.payId);
            const after = await cj.find(id); if (!cj.PAID.has(after.status)) throw new Wait("لم يؤكد CJ الدفع التجريبي بعد (" + stage(after.status) + ").");
            save({ ok: true, text: `نجحت التجربة دون خصم: «${product.name}» بطريقة ${method}، والتكلفة لو كان حقيقيًا ${sar(bill.usd)} ريالًا.` });
        } catch (error) {
            const expected = error instanceof Wait || error instanceof SupplierError;
            if (!expected) console.error("Purchase rehearsal failed:", error?.message);
            save({ ok: false, text: expected ? error.message : "حدث خطأ غير متوقع في التجربة." });
        }
    });

    function update(owner, input) {
        const before = settings(owner), next = { ...before };
        if (input.enabled !== undefined) { if (typeof input.enabled !== "boolean") throw new RangeError("enabled"); next.enabled = input.enabled; }
        for (const [key, min, max] of [["perOrder", 10, 2000], ["perDay", 10, 10_000]]) if (input[key] !== undefined) {
            const value = Number(input[key]); if (input[key] === "" || !Number.isFinite(value) || value < min || value > max) throw new RangeError(key);
            next[key] = value;
        }
        if (next.perDay < next.perOrder) throw new RangeError("perDay");
        // Orders placed while it was off may have been bought by hand, so each start looks only forward.
        const since = next.enabled && !before.enabled ? iso() : row(owner)?.since ?? null;
        db.prepare("INSERT INTO purchase_settings(owner_id,state,since) VALUES (?,?,?) ON CONFLICT(owner_id) DO UPDATE SET state=excluded.state, since=excluded.since").run(owner, JSON.stringify(next), since);
        return next;
    }
    const view = owner => ({ settings: settings(owner), since: row(owner)?.since ?? null, busy: Boolean(busy), problem, spentToday: spentToday(owner, ""), configured: { cj: supplier.configured(), shopify: publisher.configured("shopify") },
        rehearsal: JSON.parse(row(owner)?.rehearsal ?? "null"),
        orders: db.prepare("SELECT id, name, status, amount, note, created_at AS createdAt FROM supplier_orders WHERE owner_id=? ORDER BY created_at DESC, id LIMIT 50").all(owner) });
    const timer = setInterval(() => { tick().catch(error => console.error("Automatic purchase round failed:", error?.message)); }, intervalMs); timer.unref();
    return { tick, rehearse, update, view, close() { closed = true; clearInterval(timer); } };
}

module.exports = { createAutoBuyer };
