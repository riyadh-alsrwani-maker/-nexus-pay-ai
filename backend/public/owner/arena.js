"use strict";

// The owner's arena: seven players race on live prices with imaginary money.
window.arenaUI = (() => {
    const $ = id => document.getElementById(id), el = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; };
    const TONE = { hunter: "#ff8a4c", wave: "#f3c25b", bounce: "#e58fa8", breaker: "#ff5f4a", mind: "#fff0d2", patient: "#b79a7a", luck: "#b98bd0" };
    const ENDED = { stop: "وقف الخسارة", target: "بلغت الهدف", time: "انتهى وقتها", gone: "اختفت من السوق" }, JUDGED = { early: "مبكر للحكم", ahead: "يهزم الحظ حتى الآن", behind: "لم يهزم الحظ" };
    const pct = x => `\u2066${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)}%\u2069`, coin = s => s.replace("-USDT", "");
    let timer, session = 0, chosen = null;
    function line(values, tone, start) {
        const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"), low = Math.min(...values, start), high = Math.max(...values, start), y = v => 38 - (v - low) / (high - low || 1) * 34;
        svg.setAttribute("viewBox", "0 0 160 42"); svg.setAttribute("preserveAspectRatio", "none"); svg.setAttribute("aria-hidden", "true");
        for (const [points, stroke, width] of [[`0,${y(start)} 160,${y(start)}`, "#ffffff40", 1], [values.map((v, i) => `${(i / Math.max(1, values.length - 1) * 160).toFixed(1)},${y(v).toFixed(1)}`).join(" "), tone, 2.4]]) { const p = document.createElementNS(NS, "polyline"); for (const [k, v] of Object.entries({ points, stroke, "stroke-width": width, fill: "none", "vector-effect": "non-scaling-stroke", "stroke-linejoin": "round" })) p.setAttribute(k, v); svg.append(p); }
        return svg;
    }
    function lane(p, i, data, most) {
        const li = el("li", null, "arena-lane"), button = el("button", null, "arena-row"), change = p.equity / data.start - 1, track = el("div", null, "arena-track"), bar = el("i"), more = el("div", null, "arena-more"); li.style.setProperty("--tone", TONE[p.id]);
        button.type = "button"; button.setAttribute("aria-expanded", String(chosen === p.id)); more.hidden = chosen !== p.id; bar.style.width = `${Math.max(3, p.equity / most * 100)}%`; track.append(bar);
        const name = el("span", null, "arena-name"); name.append(el("b", p.name), el("small", p.control ? "للمقارنة" : JUDGED[p.judged]));
        const money = el("span", null, "arena-money"); money.append(el("b", "$" + Math.round(p.equity).toLocaleString("en-US")), el("small", pct(change)));
        button.append(el("span", String(i + 1), "arena-place"), name, track, line(p.curve, TONE[p.id], data.start), money);
        more.append(el("p", p.rule + "."), el("p", `${p.closed} صفقة مغلقة، ربح منها ${p.won}. أكبر هبوط ${(p.drop * 100).toFixed(1)}٪.`)); if (p.note) more.append(el("p", p.note));
        const list = el("ul"); list.append(...(p.open.length ? p.open.map(t => { const x = el("li"); x.append(el("b", coin(t.symbol)), t.young ? el("em", "جديدة") : "", el("span", t.why), el("strong", pct(t.gain))); return x; }) : [el("li", "لا يملك شيئًا الآن. الانتظار قرار أيضًا.")])); more.append(list);
        button.onclick = () => { chosen = chosen === p.id ? null : p.id; for (const row of $("arena-board").children) { const on = row.dataset.id === chosen; row.children[0].setAttribute("aria-expanded", String(on)); row.children[1].hidden = !on; } };
        li.dataset.id = p.id; li.append(button, more); return li;
    }
    const usd = n => `\u2066$${n.toFixed(2)}\u2069`, tell = text => { $("diary-status").textContent = text; };
    async function save(path, body, done) { try { await request("academy/arena/diary" + path, { body }); tell(done); await refresh(); } catch (error) { tell(error.message); } }
    function diary(d) {
        $("diary-day").hidden = !d.began; $("diary-day").textContent = `اليوم ${d.day} من 30`;
        $("diary-sum").replaceChildren(...[["رصيدك", usd(d.total), pct(d.total / d.start - 1)], ["نقدًا", usd(d.cash), "متاح للشراء"], ["حد التوقف", usd(d.floor), "عنده تتوقف وتراجع"]].map(([name, value, note]) => { const box = el("div"); box.append(el("small", name), el("b", value), el("small", note)); return box; }));
        $("diary-stop").hidden = !d.stop; $("diary-stop").textContent = d.stop ? "وصلت حد التوقف. لا تفتح صفقة جديدة اليوم، وراجع ما حدث أولًا." : "";
        if (!$("diary-list").contains(document.activeElement)) $("diary-list").replaceChildren(...d.trades.map(t => {
            const li = el("li"), drop = el("button", "احذف", "diary-drop"); drop.type = "button"; let sure = false; li.append(el("b", t.coin), el("span", "دفعت " + usd(t.spent)));
            drop.onclick = () => { if (!sure) { sure = true; drop.textContent = "تأكيد الحذف"; setTimeout(() => { sure = false; drop.textContent = "احذف"; }, 5000); return; } save(`/${t.id}/remove`, {}, "حُذفت."); };
            if (t.closed === null) { const form = el("form"), input = el("input"), ok = el("button", "بعت"); Object.assign(input, { type: "number", min: "0", step: "0.01", required: true, inputMode: "decimal", placeholder: "كم وصلك؟", dir: "ltr" }); input.setAttribute("aria-label", `كم وصلك من بيع ${t.coin} بالدولار؟`); form.append(input, ok); form.onsubmit = event => { event.preventDefault(); input.blur(); save(`/${t.id}/sell`, { got: Number(input.value) }, "سُجّل البيع."); }; li.append(form); }
            else li.append(el("span", "وصلك " + usd(t.got)), el("strong", pct(t.got / t.spent - 1)));
            li.append(drop); return li;
        }));
        const race = $("diary-race"); race.replaceChildren(); if (!d.rivals.length) return;
        const all = [...d.rivals, { id: "me", name: "أنت، بمال حقيقي", total: d.total }].sort((a, b) => b.total - a.total), most = all[0].total, list = el("ol", null, "diary-race");
        list.append(...all.map(r => { const li = el("li"), track = el("div", null, "arena-track"), bar = el("i"); li.dataset.me = String(r.id === "me"); li.style.setProperty("--tone", TONE[r.id] ?? "#e6bd6c"); bar.style.width = `${Math.max(3, r.total / most * 100)}%`; track.append(bar); li.append(el("b", r.name), track, el("strong", usd(r.total))); return li; }));
        race.append(el("h4", "لو بدأ كل وكيل بـ20 دولارًا في يومك الأول"), list);
    }
    $("diary-buy").onsubmit = async event => { event.preventDefault(); const form = event.target, v = new FormData(form); await save("", { coin: v.get("coin"), spent: Number(v.get("spent")) }, "سُجّل الشراء."); if ($("diary-status").textContent === "سُجّل الشراء.") form.reset(); };
    async function refresh() {
        // The next look is booked first, so one failed request cannot end the updates.
        const current = session; clearTimeout(timer); timer = setTimeout(refresh, 5 * 60_000);
        let data; try { data = await request("academy/arena"); }
        catch (error) { if (current === session) $("arena-status").textContent = $("arena-board").children.length ? "تعذّر تحديث العرض. المعروض من آخر تحديث ناجح." : error.message; return; }
        if (current !== session) return;
        $("arena-day").textContent = data.started ? `اليوم ${data.days + 1}` : "لم تبدأ"; $("arena-status").textContent = !data.enabled ? "الساحة تنتظر مصدر الأسعار." : data.failure ? "تعذّر جلب الأسعار في الجولة الأخيرة. نحاول من جديد بعد دقائق." : data.started ? "" : "تبدأ الجولة الأولى خلال دقائق.";
        const most = Math.max(...data.players.map(p => p.equity), data.start); $("arena-board").replaceChildren(...data.players.map((p, i) => lane(p, i, data, most)));
        diary(data.diary);
        const names = Object.fromEntries(data.players.map(p => [p.id, p.name]));
        $("arena-trades").replaceChildren(...(data.trades.length ? data.trades.map(t => { const li = el("li"); li.style.setProperty("--tone", TONE[t.player]); li.append(el("i"), el("b", names[t.player]), el("span", coin(t.symbol)), el("span", ENDED[t.ended]), el("strong", pct(t.gain))); return li; }) : [el("li", "لا صفقات مغلقة بعد.")]));
    }
    return { start: refresh, clear() { session++; clearTimeout(timer); $("arena-board").replaceChildren(); $("arena-trades").replaceChildren(); } };
})();
