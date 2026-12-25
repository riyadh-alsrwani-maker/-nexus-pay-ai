"use strict";

// Buying from CJ, one documented step at a time: create (unpaid) -> cart -> confirm -> bill -> pay from the CJ wallet.
// The same order number never creates a second order, and only pay() spends money. Rules about when to buy live in autoBuyer.js.

const PAID = new Set(["UNSHIPPED", "PENDING", "PROCESSING", "SHIPPED", "DELIVERED"]);
const GONE = new Set(["CANCELLED", "TRASH"]);
const cut = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
// CJ's block codes that can reach an order like ours, in the owner's language.
const BLOCK = { 1: "منتج في الطلب لم يعد متاحًا", 2: "المخزون لا يكفي", 3: "لم تُحدد طريقة الشحن", 4: "يلزم حساب الشحن من جديد", 5: "تغيّر مبلغ الطلب", 6: "الطلب يتغيّر عند المورد الآن", 7: "كميات الطلب غير متطابقة",
    11: "بيانات العنوان أو الجوال ناقصة أو غير صحيحة", 12: "انتهى خصم المنتج وعاد سعره", 19: "طريقة الشحن غير متاحة", 22: "أوقفته مراجعة المخاطر عند CJ", 32: "حسابك في CJ مقيّد", 35: "التكلفة أعلى من الحد في حساب CJ",
    42: "المستودع غير متاح", 201: "التغليف غير متوفر", 202: "خدمة في الطلب غير متوفرة", 301: "رقم الطلب مكرر", 302: "طريقة الشحن غير مضبوطة", 303: "يبدو الطلب مكررًا" };
const PAY = { 1604000: "الرصيد في CJ لا يكفي", 1604001: "الدفع من الرصيد مقيّد في حسابك. ادفع من موقع CJ", 1603001: "لم يكتمل الدفع في CJ" };
const SLOW = 60_000; // CJ asks for at least a minute on the cart and billing steps

function createCjOrders({ call, SupplierError }) {
    const refuse = text => new SupplierError("CJ: " + text);
    const reasons = data => [...new Set((data?.interceptOrders ?? []).flatMap(order => order.interceptReason ?? []).map(reason => BLOCK[reason.interceptReasonCode] ?? "رمز السبب " + (Number(reason.interceptReasonCode) || "غير معروف")))].join("، ");

    return {
        PAID, GONE,
        // The variants behind the SKUs and the cheapest method that arrives in time, for this exact basket and address.
        async quote(lines, { origin, country, zip, maxShipDays }) {
            const products = [];
            for (const { sku, quantity } of lines) {
                const variant = (await call("/product/query", { params: { variantSku: sku } }))?.variants?.find(item => item.variantSku === sku);
                if (!variant?.vid) throw refuse("المنتج " + cut(sku, 40) + " لم يعد متاحًا");
                products.push({ vid: variant.vid, quantity });
            }
            const options = await call("/logistic/freightCalculate", { body: { startCountryCode: origin, endCountryCode: country, ...(zip ? { zip } : {}), products } });
            const best = (Array.isArray(options) ? options : []).map(option => ({ name: option.logisticName, days: Math.max(...(String(option.logisticAging ?? "").match(/\d+/g) ?? [Infinity]).map(Number)),
                cost: Math.max(Number(option.totalPostageFee) || 0, Number(option.logisticPrice) || 0) }))
                .filter(option => option.name && option.cost > 0 && option.days <= maxShipDays).sort((a, b) => a.cost - b.cost)[0];
            if (!best) throw refuse(`لا توجد طريقة شحن تصل خلال ${maxShipDays} يومًا`);
            return { products, method: best.name };
        },
        async create({ number, address, countryName, origin, method, products, email, sandbox = false }) {
            const data = await call("/shopping/order/createOrderV2", { timeout: SLOW, body: { orderNumber: number, payType: 3, isSandbox: sandbox ? 1 : 0, fromCountryCode: origin, logisticName: method,
                shippingCustomerName: cut(address.name, 50), shippingAddress: cut(address.address1, 500), shippingAddress2: cut(address.address2, 500), shippingCity: cut(address.city, 50),
                shippingProvince: cut(address.province || address.city, 50), shippingZip: cut(address.zip, 20), shippingCountryCode: address.country, shippingCountry: countryName,
                shippingPhone: cut(address.phone, 20), email: cut(email, 50), products } });
            if (!data?.orderId) throw refuse("لم يؤكد المورد إنشاء الطلب");
            if (data.logisticsMiss === true) throw refuse("الطلب بلا طريقة شحن");
            return String(data.orderId);
        },
        async find(id) {
            const data = await call("/shopping/order/getOrderDetail", { params: { orderId: id } });
            if (!data?.orderStatus) throw refuse("لم أجد الطلب عند المورد");
            return { status: data.orderStatus, shipment: data.cjOrderId || null, sandbox: Number(data.isSandbox) === 1, amount: Number(data.orderAmount) || 0,
                tracking: data.trackNumber ? { number: String(data.trackNumber), ...(/^https:\/\//.test(data.trackingUrl ?? "") ? { url: data.trackingUrl } : {}), ...(data.trackingProvider ? { company: cut(data.trackingProvider, 60) } : {}) } : null };
        },
        // Both steps report blocked orders inside a successful answer.
        async toCart(id) {
            const data = await call("/shopping/order/addCart", { timeout: SLOW, body: { cjOrderIdList: [id] } });
            if (data?.interceptOrders?.length) throw refuse("أوقف المورد الطلب (" + (reasons(data) || "بلا سبب") + ")");
        },
        async confirm(id) {
            const data = await call("/shopping/order/addCartConfirm", { timeout: SLOW, body: { cjOrderIdList: [id] } });
            if (data?.interceptOrders?.length || data?.result === 1 || data?.result === 2) throw refuse("أوقف المورد الطلب (" + (reasons(data) || "بلا سبب") + ")");
        },
        // The final amount in USD. Nothing is charged yet.
        async bill(shipment) {
            for (let turn = 0; turn < 3; turn++) {
                const data = await call("/shopping/order/saveGenerateParentOrder", { timeout: SLOW, body: { shipmentOrderId: shipment } });
                if (data?.result === 0 && data.payId && Number(data.orderMoney) > 0) return { payId: data.payId, usd: Number(data.orderMoney), orders: data.successOrders?.length ?? 1 };
                if (![5, 9].includes(data?.result)) throw refuse("تعذّر إصدار فاتورة الطلب" + (reasons(data) ? " (" + reasons(data) + ")" : ""));
            }
            throw refuse("تغيّر مبلغ الطلب أثناء إصدار الفاتورة");
        },
        balance: async () => Number((await call("/shopping/pay/getBalance"))?.amount) || 0,
        async pay(shipment, payId) {
            try { await call("/shopping/pay/payBalanceV2", { timeout: SLOW, body: { shipmentOrderId: shipment, payId } }); }
            catch (error) { throw PAY[error.code] ? Object.assign(refuse(PAY[error.code]), { uncertain: error.uncertain }) : error; }
        }
    };
}

module.exports = { createCjOrders };
