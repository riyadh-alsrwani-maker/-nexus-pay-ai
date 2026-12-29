"use strict";

// Is the Asia breakout still behaving as it did in the test? The last 20 trades are added up in stops: a loss is about -1,
// a win about 0.35. In 5% of random groups of 20 from the test the sum was below -3.8, so a lower one rings the alarm.
// It only informs the owner: in the test, pausing after such a run did not help.
const LAST = 20, WORST = -3.8;
const MARK = "| M1 asiaBreakout: "; // how the desk writes the rule into an order's reason
const isBreakout = order => (order.rationale ?? "").includes(MARK);
const inStops = ({ profit, volume, reference_price: entry, stop_loss: stop }) => profit / (Math.abs(entry - stop) * volume * 100);

// orders: newest first, as the execution bridge lists them.
function healthOf(orders) {
    const closed = orders.filter(order => isBreakout(order) && order.closed_at !== null && Number.isFinite(order.profit));
    if (closed.length < LAST) return { trades: closed.length, result: null, alarm: false };
    const result = Number(closed.slice(0, LAST).reduce((sum, order) => sum + inStops(order), 0).toFixed(2));
    return { trades: closed.length, result, alarm: result < WORST };
}

module.exports = { healthOf, MARK };
