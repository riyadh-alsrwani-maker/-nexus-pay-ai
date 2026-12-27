"use strict";

const { ExecutionError } = require("./executionBridge");
const { MIN_BARS } = require("./mt5Momentum");

const MINUTE = 60, MAX_BARS = 120;
const REPORT_SKEW = 60;   // the terminal's computer clock, same window as the request signature
const BROKER_SKEW = 15;   // quote and candle times come from the broker's clock
const LOSS_PERCENTS = [5, 10, 15, 20, 30, 50]; // the ceilings the owner can choose in the terminal
const QUOTE_AGE = 30, REPORT_AGE_MS = 30_000;

const refuse = message => { throw new ExecutionError(message, 400); };

function checkedQuote(quote, now) {
    if (!Number.isFinite(quote?.bid) || !Number.isFinite(quote?.ask) || quote.bid <= 0 || quote.ask < quote.bid ||
        !Number.isSafeInteger(quote.time) || quote.time <= 0 || quote.time > now + BROKER_SKEW) refuse("Invalid quote");
    return { bid: quote.bid, ask: quote.ask, time: quote.time };
}

// The balance the broker day started with, and the highest share of it that the agent may put at risk today.
function checkedLoss(account) {
    if (!Number.isFinite(account?.dayStart) || account.dayStart <= 0 || account.dayStart > 1e9 || !LOSS_PERCENTS.includes(account.lossPercent)) refuse("Invalid daily loss limit");
    return { start: account.dayStart, ceiling: account.lossPercent };
}

function checkedCandles(candles, now) {
    if (!Array.isArray(candles) || candles.length < MIN_BARS || candles.length > MAX_BARS) refuse("Expected " + MIN_BARS + " to " + MAX_BARS + " M1 candles");
    let previous = 0;
    return candles.map(bar => {
        const { time, open, high, low, close, volume } = bar ?? {};
        if (!Number.isSafeInteger(time) || time % MINUTE || time <= previous ||
            ![open, high, low, close, volume].every(Number.isFinite) || low <= 0 || volume < 0 ||
            low > Math.min(open, close) || high < Math.max(open, close) || time + MINUTE > now + BROKER_SKEW) refuse("Invalid M1 candle");
        previous = time;
        return { time, open, high, low, close, volume };
    });
}

// Prices of one terminal, kept in memory per symbol. The caller has already checked the request
// signature and the account. Candles arrive once a minute, quotes with every report.
function createDemoFeed({ symbols, clock = Date.now, mode = "demo" }) {
    const latest = new Map();

    // Returns the symbol and, when this report brought a newer closed candle, the candles.
    function accept(text) {
        let report;
        try { report = JSON.parse(text); } catch { refuse("Invalid market report"); }
        const { symbol, sentAt, quote, candles, account } = report ?? {};
        if (!symbols.includes(symbol)) refuse("Unknown symbol");
        const receivedAt = clock(), now = Math.floor(receivedAt / 1000);
        if (!Number.isSafeInteger(sentAt) || Math.abs(sentAt - now) > REPORT_SKEW) refuse("Report time is outside the allowed window");
        const day = checkedLoss(account);
        const checked = checkedQuote(quote, now), bars = candles === undefined ? null : checkedCandles(candles, now);
        const known = latest.get(symbol)?.barTime ?? 0, barTime = bars?.at(-1).time ?? known;
        latest.set(symbol, { quote: checked, barTime: Math.max(known, barTime), receivedAt });
        return { symbol, day, candles: barTime > known ? bars : null, reply: latest.get(symbol).barTime ? "OK\n" : "CANDLES\n" };
    }

    function view(symbol) {
        const seen = latest.get(symbol);
        if (!seen) return { status: "waiting" };
        const status = clock() - seen.receivedAt >= REPORT_AGE_MS ? "stale" : "connected";
        const fresh = status === "connected" && clock() / 1000 - seen.quote.time <= QUOTE_AGE;
        return { status, symbol, accountMode: mode, risk: { halted: false }, ...(fresh ? { quote: seen.quote } : {}) };
    }

    return { accept, view };
}

module.exports = { createDemoFeed };
