"use strict";

window.executionUI = (() => {
    const panel = element("execution-panel");
    const statusBox = element("execution-status");
    const ordersBox = element("execution-orders");
    const message = element("execution-message");
    const haltButton = element("execution-halt");
    const short = new Intl.NumberFormat("ar", { maximumFractionDigits: 6 });
    const labels = {
        pending_approval: "بانتظار موافقتك", approved: "موافَق عليه، بانتظار EA", dispatched: "أُرسل إلى MT5",
        filled: "نُفّذ", failed: "فشل", rejected: "مرفوض", cancelled: "ملغى", expired: "منتهي الصلاحية"
    };
    let halted = true;
    const columns = ["الرمز", "الاتجاه", "الحجم", "سعر المرجع", "وقف الخسارة", "جني الربح", "الحالة", "إجراء"];

    function make(tag, content, className) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (content !== undefined) node.textContent = content;
        return node;
    }

    function setHaltLabel() {
        haltButton.textContent = halted ? "استئناف التنفيذ" : "إيقاف التنفيذ فوراً";
    }

    function renderStatus(state) {
        if (!state.enabled) {
            statusBox.replaceChildren(make("p", "طابور التنفيذ غير مفعّل على الخادم. حدّد NEXUS_EXECUTION_LEDGER_PATH لتفعيله.", "execution-warning"));
            ordersBox.replaceChildren();
            haltButton.disabled = true;
            return;
        }
        haltButton.disabled = false;
        halted = state.halted;
        setHaltLabel();
        const card = summaryCard("حالة التنفيذ", [
            ["الحالة", halted ? "متوقف" : "يعمل"],
            ["نوع الحساب المطلوب", state.mode === "demo" ? "Demo (تجريبي)" : "Live (حقيقي)"],
            ["الربح والخسارة المحققة اليوم", short.format(state.dailyRealizedPnl) + " من حد خسارة " + short.format(state.limits.maxDailyLoss)],
            ["أقصى حجم للصفقة", short.format(state.limits.maxLots) + " lot"],
            ["برنامج EA", state.eaConfigured ? "السر مضبوط" : "السر غير مضبوط (NEXUS_EXECUTION_EA_SECRET)"]
        ]);
        card.querySelector("dd").className = "execution-state";
        card.querySelector("dd").dataset.halted = String(halted);
        const nodes = [card];
        if (state.dailyLossLimitReached) nodes.push(make("p", "بلغت الخسارة اليومية حدّها: أُوقف التنفيذ ولا يمكن اعتماد أوامر جديدة حتى بداية يوم UTC التالي.", "execution-warning"));
        if (state.mode === "live") nodes.push(make("p", "الوضع حقيقي: ستُنفَّذ الأوامر بأموال فعلية.", "execution-warning"));
        statusBox.replaceChildren(...nodes);
    }

    function orderRow(order) {
        const row = make("tr");
        const side = order.side === "buy" ? "شراء" : "بيع";
        const cells = [order.symbol, side, short.format(order.volume), short.format(order.reference_price), short.format(order.stop_loss),
            order.take_profit === null ? "—" : short.format(order.take_profit), labels[order.status] ?? order.status];
        row.append(...cells.map((value, index) => {
            const cell = make("td", value);
            cell.dataset.label = columns[index];
            return cell;
        }));
        const controls = make("td", undefined, "execution-actions");
        controls.dataset.label = columns[7];
        const add = (text, route) => {
            const button = make("button", text);
            button.type = "button";
            button.onclick = async () => {
                button.disabled = true;
                try {
                    await request("execution/orders/" + order.id + "/" + route, { body: {} });
                    message.textContent = "";
                } catch (error) {
                    message.textContent = error.message;
                }
                await refresh();
            };
            controls.append(button);
        };
        if (order.status === "pending_approval") { add("اعتمد", "approve"); add("ارفض", "reject"); }
        if (order.status === "approved") add("ألغِ", "cancel");
        if (order.error) controls.append(make("span", order.error));
        if (order.profit !== null) controls.append(make("span", "الناتج: " + short.format(order.profit)));
        row.append(controls);
        return row;
    }

    function renderOrders(list) {
        if (!list.length) {
            ordersBox.replaceChildren(make("p", "لا توجد أوامر بعد. حلّل السوق أعلاه ثم اضغط اقترح أمراً."));
            return;
        }
        const table = make("table", undefined, "trading-table stacked");
        const head = make("tr");
        for (const label of columns) {
            const cell = make("th", label);
            cell.scope = "col";
            head.append(cell);
        }
        table.append(make("caption", "آخر الأوامر"), make("thead"), make("tbody"));
        table.tHead.append(head);
        table.tBodies[0].append(...list.map(orderRow));
        const wrapper = make("div", undefined, "trading-table-wrap");
        wrapper.append(table);
        ordersBox.replaceChildren(wrapper);
    }

    async function refresh() {
        const session = token;
        try {
            const state = await request("execution/status");
            if (session !== token) return;
            renderStatus(state);
            if (!state.enabled) return;
            const { orders } = await request("execution/orders");
            if (session === token) renderOrders(orders);
        } catch (error) {
            if (session === token) message.textContent = error.message;
        }
    }

    action("execution-propose-form", "submit", async () => {
        const session = token;
        if (window.tradingDeskUI.feedIsStale()) throw Error("بيانات MT5 المحمّلة متقادمة. حدّث الشموع قبل اقتراح أمر.");
        const body = { ...window.tradingDeskUI.readAnalysisInput(), volume: Number(element("execution-volume").value) };
        const result = await request("execution/propose", { body });
        if (session !== token) return;
        message.textContent = result.order
            ? "أُضيف أمر " + (result.order.side === "buy" ? "شراء" : "بيع") + " بانتظار موافقتك. تنتهي صلاحيته خلال دقائق."
            : "لم يُقترح أمر: لا يوجد إجماع واضح بين البروفيسورات.";
        await refresh();
    }, "execution-message", "جارٍ تحليل السوق واقتراح الأمر…");

    haltButton.onclick = async () => {
        haltButton.disabled = true;
        try {
            await request("execution/halt", { body: { halted: !halted } });
            message.textContent = "";
        } catch (error) {
            message.textContent = error.message;
        }
        await refresh();
    };
    element("execution-refresh").onclick = () => { message.replaceChildren(); refresh(); };
    panel.addEventListener("toggle", () => { if (panel.open) refresh(); });

    return { clear() {
        element("execution-propose-form").reset();
        statusBox.replaceChildren();
        ordersBox.replaceChildren();
        message.replaceChildren();
        panel.open = false;
        halted = true;
    } };
})();
