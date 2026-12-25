"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Database = require("better-sqlite3");
const express = require("express");
const { createCjSupplier, NAME } = require("../services/cjSupplier");
const { createAutoBuyer } = require("../services/autoBuyer");
const { createPurchasesRouter } = require("../routes/purchases");
const { createPublisher } = require("../services/storePublisher");

const ID = "gid://shopify/Order/5001";
const paidOrder = extra => ({ id: ID, name: "#1001", test: false, createdAt: "2026-12-25T10:00:00Z", cancelled: false, financial: "PAID", fulfillment: "UNFULFILLED", risk: "NONE",
    total: 89, currency: "SAR", email: "", lines: [{ id: "l1", sku: "CJ1", quantity: 1, physical: true }],
    address: { name: "عميل تجربة", address1: "شارع 1", address2: "", city: "الرياض", province: "", zip: "12345", country: "SA", phone: "0500000000" }, ...extra });

// A small CJ: orders move through the documented states, and paying takes money from the wallet.
function fakeCj({ goods = 6, freight = 4, balance = 100, onPay, onCart } = {}) {
    const state = { orders: new Map(), balance, charges: [], calls: [] };
    const ok = data => Response.json({ code: 200, result: true, success: true, data }), no = (code, message) => Response.json({ code, result: false, success: false, message, data: null });
    const find = id => [...state.orders.values()].find(o => o.orderId === id || o.orderNum === id);
    const supplier = createCjSupplier({ gapMs: 0, env: { NEXUS_CJ_API_KEY: "cj-secret" }, fetchImpl: async (url, options) => {
        const { pathname, searchParams } = new URL(url), body = options.body && JSON.parse(options.body), step = pathname.split("/").at(-1);
        state.calls.push({ step, body, method: options.method });
        if (step === "getAccessToken") return ok({ accessToken: "tok" });
        if (step === "query") return ok({ variants: [{ vid: "v-" + searchParams.get("variantSku"), variantSku: searchParams.get("variantSku") }] });
        if (step === "freightCalculate") return ok([{ logisticName: "Slow", logisticAging: "20-40", logisticPrice: 1 }, { logisticName: "Fast", logisticAging: "7-12", logisticPrice: freight }]);
        if (step === "createOrderV2") {
            if (!state.orders.has(body.orderNumber)) state.orders.set(body.orderNumber, { orderId: "C" + (state.orders.size + 1), orderNum: body.orderNumber, orderStatus: "CREATED", isSandbox: body.isSandbox ?? 0, trackNumber: null, cjOrderId: null });
            return ok({ orderId: state.orders.get(body.orderNumber).orderId, logisticsMiss: false });
        }
        if (step === "getOrderDetail") return ok(find(searchParams.get("orderId")));
        if (step === "addCart") { if (onCart) return onCart(ok); find(body.cjOrderIdList[0]).orderStatus = "IN_CART"; return ok({ addSuccessOrders: body.cjOrderIdList, interceptOrders: [] }); }
        if (step === "addCartConfirm") { const o = find(body.cjOrderIdList[0]); o.orderStatus = "UNPAID"; o.cjOrderId = "P-" + o.orderId; return ok({ result: 0, shipmentsId: o.cjOrderId, interceptOrders: [] }); }
        if (step === "saveGenerateParentOrder") return ok({ result: 0, payId: "PAY1", orderMoney: goods + freight, successOrders: ["SD1"], interceptOrders: [] });
        if (step === "getBalance") return ok({ amount: state.balance });
        if (step === "payBalanceV2") {
            const o = [...state.orders.values()].find(x => x.cjOrderId === body.shipmentOrderId);
            const charge = () => { if (!o.isSandbox) { state.balance -= goods + freight; state.charges.push(goods + freight); } o.orderStatus = "UNSHIPPED"; return ok(body.shipmentOrderId); };
            return onPay ? onPay({ charge, no, order: o }) : charge();
        }
        throw new Error("unexpected " + pathname);
    } });
    return { supplier, state };
}

function shop(t, { orders = [paidOrder()], cj = {}, settings = {}, enable = true } = {}) {
    const db = new Database(":memory:"), now = { value: Date.parse("2026-12-25T09:00:00Z") }, fulfilled = [], store = { orders };
    db.exec("CREATE TABLE supplier_products (owner_id INTEGER, sku TEXT, name TEXT, supplier TEXT, origin TEXT)");
    db.prepare("INSERT INTO supplier_products VALUES (1,'CJ1','Clip',?,'CN'),(1,'LOCAL','Box','مورد محلي','CN')").run(NAME);
    const publisher = { configured: () => true, paidOrders: async () => store.orders.filter(o => o.financial === "PAID"), getOrder: async id => store.orders.find(o => o.id === id) ?? null,
        fulfil: async (id, skus, tracking) => { fulfilled.push({ id, skus, tracking }); } };
    const { supplier, state } = fakeCj(cj), make = () => createAutoBuyer(db, { supplier, publisher, owner: () => 1, clock: () => now.value, selling: () => ({ countries: ["SA"], maxShipDays: 12 }) });
    const buyer = make(); t.after(() => { buyer.close(); db.close(); });
    if (enable) buyer.update(1, { enabled: true, ...settings });
    now.value = Date.parse("2026-12-25T10:05:00Z");
    return { db, buyer, make, state, store, fulfilled, now, first: () => buyer.view(1).orders[0], later: async minutes => { now.value += minutes * 60_000; await buyer.tick(); } };
}

test("a paid order is bought once, at the final CJ amount, with the customer's address and the cheapest method in time", async t => {
    const { buyer, state, first, later, db } = shop(t);
    await buyer.tick(); await later(90); await later(90);
    assert.deepEqual(state.charges, [10]); assert.equal(first().status, "paid"); assert.equal(first().amount, 37.5);
    const { body } = state.calls.find(c => c.step === "createOrderV2");
    assert.deepEqual([body.orderNumber, body.payType, body.logisticName, body.fromCountryCode, body.shippingCountryCode, body.shippingCountry, body.shippingCity, body.products], ["MIRACLE-5001", 3, "Fast", "CN", "SA", "Saudi Arabia", "الرياض", [{ vid: "v-CJ1", quantity: 1 }]]);
    assert.ok(!/عميل تجربة|0500000000|شارع/.test(JSON.stringify(db.prepare("SELECT * FROM supplier_orders").all())), "no customer details are kept");
});

test("nothing is bought before the owner turns it on, nor for orders placed before that", async t => {
    const off = shop(t, { enable: false }); await off.buyer.tick(); assert.equal(off.state.calls.length, 0);
    const old = shop(t, { orders: [paidOrder({ createdAt: "2026-12-25T08:59:00Z" })] }); await old.buyer.tick(); assert.equal(old.state.calls.length, 0);
});

test("test, unsafe, incomplete and foreign orders are never bought", async t => {
    for (const [extra, reason] of [[{ test: true }], [{ lines: [{ id: "l", sku: "LOCAL", quantity: 1, physical: true }] }], [{ risk: "CANCEL" }, /احتيال/], [{ risk: "INVESTIGATE" }, /احتيال/],
        [{ address: { ...paidOrder().address, phone: "" } }, /جوال/], [{ address: { ...paidOrder().address, country: "US" } }, /الدول/], [{ address: null }, /عنوان/], [{ currency: "USD" }, /الريال/]]) {
        const { buyer, state, first } = shop(t, { orders: [paidOrder(extra)] }); await buyer.tick();
        assert.deepEqual(state.charges, []); assert.equal(state.orders.size, 0);
        if (reason) { assert.equal(first().status, "open"); assert.match(first().note, reason); } else assert.equal(first(), undefined);
    }
});

test("the order limit, the daily limit, a loss and an empty wallet all stop the payment", async t => {
    const over = shop(t, { cj: { goods: 60 }, orders: [paidOrder({ total: 900 })] }); await over.buyer.tick();
    assert.deepEqual(over.state.charges, []); assert.match(over.first().note, /حد الطلب/);
    const loss = shop(t, { cj: { goods: 30 } }); await loss.buyer.tick(); assert.deepEqual(loss.state.charges, []); assert.match(loss.first().note, /خسارة/);
    const poor = shop(t, { cj: { balance: 3 } }); await poor.buyer.tick(); assert.deepEqual(poor.state.charges, []); assert.match(poor.first().note, /رصيد/);
    poor.state.balance = 50; await poor.later(61); assert.deepEqual(poor.state.charges, [10]);
    const day = shop(t, { settings: { perOrder: 50, perDay: 50 }, orders: [paidOrder(), paidOrder({ id: "gid://shopify/Order/5002", name: "#1002" })] }); await day.buyer.tick();
    assert.equal(day.state.charges.length, 1); assert.match(day.buyer.view(1).orders.find(o => o.status === "open").note, /اليومي/);
    await day.later(24 * 60); assert.equal(day.state.charges.length, 2, "the rest is bought the next day");
});

test("an order cancelled, refunded or shipped by hand before payment is closed", async t => {
    for (const change of [{ cancelled: true }, { financial: "REFUNDED" }, { fulfillment: "FULFILLED" }]) {
        const { buyer, state, store, first, later } = shop(t, { cj: { balance: 0 } }); await buyer.tick();
        store.orders = [paidOrder(change)]; state.balance = 100; await later(61);
        assert.deepEqual(state.charges, []); assert.equal(first().status, "closed");
    }
});

test("a lost payment answer is settled from CJ's own record and never charged twice", async t => {
    let lost = true;
    const { buyer, state, first, later, make } = shop(t, { cj: { onPay: ({ charge }) => { const answer = charge(); if (lost) { lost = false; throw new Error("socket"); } return answer; } } });
    await buyer.tick(); assert.equal(first().status, "paying"); assert.equal(first().amount, 37.5, "it already counts toward the daily limit");
    buyer.close(); const again = make(); t.after(() => again.close());
    await later(20); await again.tick(); assert.equal(first().status, "paid"); assert.deepEqual(state.charges, [10]);
});

test("a payment CJ refused is not counted as spent and is tried again later", async t => {
    let refuse = true;
    const { buyer, state, first, later } = shop(t, { cj: { onPay: ({ charge, no }) => refuse ? no(1603001, "pay fail") : charge() } });
    await buyer.tick(); assert.equal(first().status, "open"); assert.equal(first().amount, 0); refuse = false; await later(61);
    assert.equal(first().status, "paid"); assert.deepEqual(state.charges, [10]);
});

test("an order CJ blocks shows the reason in Arabic and is not paid", async t => {
    const { buyer, state, first } = shop(t, { cj: { onCart: ok => ok({ addSuccessOrders: [], interceptOrders: [{ orderCode: "C1", interceptReason: [{ interceptReasonCode: 2, simpleTip: "Insufficient inventory." }] }] }) } });
    await buyer.tick(); assert.match(first().note, /المخزون لا يكفي/); assert.doesNotMatch(first().note, /[a-z]{4}/i); assert.deepEqual(state.charges, []);
});

test("a wallet CJ refuses is explained in Arabic", async t => {
    for (const [code, reason] of [[1604000, /الرصيد/], [1604001, /مقيّد/]]) {
        const { buyer, first } = shop(t, { cj: { onPay: ({ no }) => no(code, "x") } }); await buyer.tick(); assert.match(first().note, reason);
    }
});

test("turning it off stops new purchases, and tracking still reaches the store once", async t => {
    const { buyer, state, first, later, fulfilled, store } = shop(t); await buyer.tick(); buyer.update(1, { enabled: false });
    store.orders.push(paidOrder({ id: "gid://shopify/Order/5003", name: "#1003" }));
    Object.assign([...state.orders.values()][0], { orderStatus: "SHIPPED", trackNumber: "TRK1", trackingUrl: "https://track.example/TRK1", trackingProvider: "Yun" });
    await later(61); await later(61);
    assert.deepEqual(fulfilled, [{ id: ID, skus: ["CJ1"], tracking: { number: "TRK1", url: "https://track.example/TRK1", company: "Yun" } }]);
    assert.equal(first().status, "shipped"); assert.equal(state.charges.length, 1);
});

test("the rehearsal walks the whole path in CJ's sandbox and spends nothing", async t => {
    const { buyer, state } = shop(t, { enable: false }); await buyer.rehearse(1);
    assert.equal(buyer.view(1).rehearsal.ok, true); assert.deepEqual(state.charges, []); assert.equal(state.calls.find(c => c.step === "createOrderV2").body.isSandbox, 1);
    const real = shop(t, { enable: false }); // CJ ignoring the sandbox flag must stop the rehearsal before payment
    const create = real.state.orders.set.bind(real.state.orders); real.state.orders.set = (key, value) => create(key, { ...value, isSandbox: 0 });
    await real.buyer.rehearse(1); assert.equal(real.buyer.view(1).rehearsal.ok, false); assert.deepEqual(real.state.charges, []);
});

test("limits are checked, and the owner's routes need the owner", async t => {
    const { buyer } = shop(t, { enable: false });
    for (const bad of [{ perOrder: 5 }, { perOrder: "x" }, { perOrder: 600 }, { perDay: 100 }, { enabled: "yes" }]) assert.throws(() => buyer.update(1, bad), RangeError, JSON.stringify(bad));
    const app = express(), audits = []; app.use(express.json());
    app.use("/p", createPurchasesRouter(buyer, { audit: (...x) => audits.push(x), auth: (req, res, next) => { if (req.get("Authorization") !== "Bearer owner") return res.sendStatus(401); req.owner = { id: 1 }; next(); } }));
    const server = app.listen(0, "127.0.0.1"); await new Promise(done => server.once("listening", done)); t.after(() => server.close());
    const at = `http://127.0.0.1:${server.address().port}/p`, headers = { Authorization: "Bearer owner", "Content-Type": "application/json" };
    assert.equal((await fetch(at)).status, 401);
    const view = await (await fetch(at, { headers })).json(); assert.deepEqual([view.settings.enabled, view.settings.perOrder, view.settings.perDay], [false, 150, 500]);
    assert.equal((await fetch(at + "/settings", { method: "POST", headers, body: JSON.stringify({ perOrder: 1 }) })).status, 400);
    assert.equal((await (await fetch(at + "/settings", { method: "POST", headers, body: JSON.stringify({ enabled: true }) })).json()).settings.enabled, true); assert.equal(audits.length, 1);
});

test("Shopify orders are read as plain facts, and only the supplier's lines are marked shipped", async () => {
    const sent = [], node = { id: ID, name: "#1001", test: false, createdAt: "2026-12-25T10:00:00Z", cancelledAt: null, displayFinancialStatus: "PAID", displayFulfillmentStatus: "UNFULFILLED", phone: "0555", email: "a@b.c", risk: { recommendation: "ACCEPT" },
        currentTotalPriceSet: { shopMoney: { amount: "89.0", currencyCode: "SAR" } }, shippingAddress: { name: "n", address1: "a", address2: null, city: "c", province: null, zip: null, countryCodeV2: "SA", phone: null },
        lineItems: { nodes: [{ id: "l1", sku: "CJ1", currentQuantity: 2, unfulfilledQuantity: 2, requiresShipping: true }, { id: "l2", sku: "CJ2", currentQuantity: 1, unfulfilledQuantity: 0, requiresShipping: true }] },
        fulfillmentOrders: { nodes: [{ id: "F1", status: "OPEN", lineItems: { nodes: [{ id: "f1", sku: "CJ1", remainingQuantity: 2 }, { id: "f2", sku: "OTHER", remainingQuantity: 1 }] } }] } };
    const publisher = createPublisher({ env: { NEXUS_SHOPIFY_SHOP: "x.myshopify.com", NEXUS_SHOPIFY_CLIENT_ID: "i", NEXUS_SHOPIFY_CLIENT_SECRET: "s" }, fetchImpl: async (url, options) => {
        if (url.endsWith("/access_token")) return Response.json({ access_token: "t", expires_in: 3600 });
        const { query, variables } = JSON.parse(options.body); sent.push({ query, variables });
        if (/fulfillmentCreate/.test(query)) { node.fulfillmentOrders.nodes = []; return Response.json({ data: { fulfillmentCreate: { fulfillment: { id: "1" }, userErrors: [] } } }); }
        return Response.json({ data: /orders\(/.test(query) ? { orders: { nodes: [{ ...node, id: variables.after ? ID + "9" : ID }], pageInfo: { hasNextPage: !variables.after, endCursor: "next" } } } : { order: node } });
    } });
    const orders = await publisher.paidOrders("2026-12-25T09:00:00.000Z"), [order] = orders;
    assert.equal(orders.length, 2, "every page is read");
    assert.match(sent[0].variables.q, /fulfillment_status:partial/, "a digital item delivered at once must not hide the rest of the order");
    assert.match(sent[0].variables.q, /financial_status:paid .*created_at:>='2026-12-25T09:00:00.000Z'/);
    assert.deepEqual([order.total, order.currency, order.risk, order.cancelled, order.address.phone, order.lines], [89, "SAR", "ACCEPT", false, "0555", [{ id: "l1", sku: "CJ1", quantity: 2, physical: true }, { id: "l2", sku: "CJ2", quantity: 0, physical: true }]], "a line already shipped by hand has nothing left to buy");
    await publisher.fulfil(ID, ["CJ1"], { number: "TRK1", url: "https://t.example/1", company: "Yun" });
    assert.deepEqual(sent.at(-1).variables.fulfillment, { notifyCustomer: true, trackingInfo: { number: "TRK1", url: "https://t.example/1", company: "Yun" }, lineItemsByFulfillmentOrder: [{ fulfillmentOrderId: "F1", fulfillmentOrderLineItems: [{ id: "f1", quantity: 2 }] }] });
    const before = sent.length; await publisher.fulfil(ID, ["CJ1"], { number: "TRK1" }); assert.ok(sent.slice(before).every(x => !/fulfillmentCreate/.test(x.query)), "an order already marked is left alone");
});
