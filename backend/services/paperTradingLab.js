"use strict";

const scale = 1_000_000n;
const maxDecimal = 1_000_000_000n * scale;

function validateFields(value, allowed, name) {
    if (!value || typeof value !== "object" || Array.isArray(value) ||
        Object.keys(value).some(key => !allowed.includes(key))) throw new RangeError("Invalid " + name + " fields");
}

function decimal(value, name, { allowZero = false, maximum = maxDecimal } = {}) {
    if (typeof value !== "string" || !/^\d{1,10}(?:\.\d{1,6})?$/.test(value)) {
        throw new RangeError(name + " must use a decimal string with up to six fractional places");
    }
    const [whole, fraction = ""] = value.split(".");
    const atoms = BigInt(whole) * scale + BigInt(fraction.padEnd(6, "0"));
    if ((!allowZero && atoms === 0n) || atoms > maximum) throw new RangeError(name + " is out of range");
    return atoms;
}

function formatAtoms(value, places) {
    const sign = value < 0n ? "-" : "";
    const digits = (value < 0n ? -value : value).toString().padStart(places + 1, "0");
    const fraction = digits.slice(-places).replace(/0+$/, "");
    return sign + digits.slice(0, -places) + (fraction ? "." + fraction : "");
}

function reviewPaperOrder(input) {
    validateFields(input, ["brokerReference", "instrument", "order", "limits"], "paper order review");
    const { brokerReference, instrument, order, limits = {} } = input;
    const reference = typeof brokerReference === "string" ? brokerReference.trim() : "";
    if (!/^[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}$/.test(reference)) throw new RangeError("Use a broker reference label of up to 40 characters");

    validateFields(instrument, ["symbol", "contractSize", "lotIncrement", "priceIncrement"], "instrument");
    const symbol = instrument.symbol === undefined ? null :
        typeof instrument.symbol === "string" ? instrument.symbol.trim().toUpperCase() : "";
    if (symbol !== null && !/^[A-Z0-9][A-Z0-9._/-]{0,15}$/.test(symbol)) throw new RangeError("Invalid instrument symbol");
    const contractSize = decimal(instrument.contractSize, "Contract size");
    const optionalDecimal = (value, name, options) => value === undefined ? null : decimal(value, name, options);
    const lotIncrement = optionalDecimal(instrument.lotIncrement, "Lot increment");
    const priceIncrement = optionalDecimal(instrument.priceIncrement, "Price increment");

    validateFields(order, ["side", "lots", "entryPrice", "stopPrice", "exitPrice"], "order");
    if (order.side !== undefined && !["buy", "sell"].includes(order.side)) throw new RangeError("Select buy or sell");
    const lots = decimal(order.lots, "Lots");
    const entry = optionalDecimal(order.entryPrice, "Entry price");
    const stop = optionalDecimal(order.stopPrice, "Stop price");
    const exit = optionalDecimal(order.exitPrice, "Exit price");
    if (lotIncrement !== null && lots % lotIncrement !== 0n) throw new RangeError("Lots must be a multiple of the lot increment");
    if (priceIncrement !== null && [entry, stop, exit].some(price => price !== null && price % priceIncrement !== 0n)) {
        throw new RangeError("Prices must be multiples of the price increment");
    }
    const direction = order.side === undefined ? null : order.side === "buy" ? 1n : -1n;
    const lossDistance = entry !== null && stop !== null && direction !== null ? (entry - stop) * direction : null;
    if (lossDistance !== null && lossDistance <= 0n) throw new RangeError("Stop price must be on the loss side");

    validateFields(limits, ["startingCapital", "maxNotional", "maxRiskFraction", "dailyLoss", "dailyLossLimit"], "limits");
    const capital = optionalDecimal(limits.startingCapital, "Starting capital");
    const maxNotional = optionalDecimal(limits.maxNotional, "Max notional");
    const riskFraction = optionalDecimal(limits.maxRiskFraction, "Max risk fraction", { maximum: 20_000n });
    if ((limits.dailyLoss === undefined) !== (limits.dailyLossLimit === undefined)) {
        throw new RangeError("Supply both daily loss and its limit, or omit both");
    }
    const dailyLoss = optionalDecimal(limits.dailyLoss, "Daily loss", { allowZero: true });
    const dailyLimit = optionalDecimal(limits.dailyLossLimit, "Daily loss limit", { maximum: 100_000n });

    const units = lots * contractSize;
    const notional = entry === null ? null : units * entry;
    const riskAtStop = lossDistance === null ? null : units * lossDistance;
    const pnl = entry !== null && exit !== null && direction !== null ? (exit - entry) * direction * units : null;
    const blockReasons = [];
    if (notional !== null && maxNotional !== null && notional > maxNotional * scale ** 2n) blockReasons.push("notional_limit");
    if (notional !== null && capital !== null && notional > capital * scale ** 2n) blockReasons.push("capital_limit");
    if (riskAtStop !== null && capital !== null && riskFraction !== null &&
        riskAtStop > capital * riskFraction * scale) blockReasons.push("risk_limit");
    if (dailyLoss !== null && capital !== null && dailyLoss * scale >= capital * dailyLimit) blockReasons.push("daily_loss_limit");
    const limitsChecked = [notional, riskAtStop, capital, maxNotional, riskFraction].every(value => value !== null);
    const metric = (value, places) => value === null ? null : formatAtoms(value, places);
    return {
        mode: "paper_only", execution: "none", verification: "submitted_parameters_only",
        brokerReference: reference, symbol, eligible: blockReasons.length ? false : limitsChecked ? true : null, blockReasons,
        metrics: {
            units: formatAtoms(units, 12), notional: metric(notional, 18), riskAtStop: metric(riskAtStop, 18),
            estimatedPnlBeforeCosts: metric(pnl, 18)
        }
    };
}

module.exports = { reviewPaperOrder };
