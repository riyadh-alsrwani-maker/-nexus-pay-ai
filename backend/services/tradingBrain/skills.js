"use strict";
/**
 * Nexus Grid AI — Trading Skills library (original, rule-based, explainable).
 * كل مهارة: شرط تفعيل واضح + صوت/نتيجة في [-1,1] + سبب نصي.
 * المهارات لا تفتح صفقات بنفسها؛ مجلس الأساتذة يجمع أصواتها،
 * ووكيلا المخاطرة والشبكة يحتفظان بالقرار النهائي والحدود.
 * Skills never place orders and never increase lot size beyond config:
 * sizing skills only reduce (scale <= 1).
 */
const clamp = (v, lo = -1, hi = 1) => Math.max(lo, Math.min(hi, v));
const off = reason => ({ active: false, score: 0, reason });
const on = (score, reason, extra = {}) => ({ active: true, score: clamp(score), reason, ...extra });

class TrendFollowingSkill {
  constructor() { this.name = "TrendFollowingSkill"; this.weight = 1.0; }
  evaluate(ctx) {
    const m = ctx.math, c = ctx.chart;
    if (!m || !c) return off("no professor data");
    if (Math.abs(m.slopeScore) < 0.25 || m.r2 < 0.35) return off(`weak trend slope=${m.slopeScore.toFixed(2)} R2=${m.r2.toFixed(2)}`);
    const structAgree = Math.sign(c.score) === Math.sign(m.slopeScore) || Math.abs(c.score) < 0.2;
    if (!structAgree) return off("structure disagrees with regression trend");
    return on(0.7 * m.slopeScore + 0.3 * c.score,
      `trend slope=${m.slopeScore.toFixed(2)} R2=${m.r2.toFixed(2)} structure=${c.label}`);
  }
}

class MeanReversionSkill {
  constructor() { this.name = "MeanReversionSkill"; this.weight = 0.9; }
  evaluate(ctx) {
    const p = ctx.physics, m = ctx.math;
    if (!p || !m) return off("no professor data");
    // Spring stretched far from equilibrium and statistics agree (high |z|,
    // low persistence) -> vote back toward the mean.
    if (Math.abs(p.spring) < 1.2 || Math.abs(m.zScore) < 1.5)
      return off(`spring=${p.spring.toFixed(2)} z=${m.zScore.toFixed(2)} not stretched`);
    if (m.persistence > 0.65) return off(`persistence=${m.persistence.toFixed(2)} trend too strong to fade`);
    return on(-Math.sign(p.spring) * Math.min(1, Math.abs(p.spring) / 3),
      `spring stretched ${p.spring.toFixed(2)} ATR, z=${m.zScore.toFixed(2)} -> reversion vote`);
  }
}

class BreakoutSkill {
  constructor() { this.name = "BreakoutSkill"; this.weight = 0.8; }
  evaluate(ctx) {
    const c = ctx.chart, p = ctx.physics;
    if (!c || !p) return off("no professor data");
    if (c.state !== "BREAKOUT_UP" && c.state !== "BREAKOUT_DOWN")
      return off(`no breakout (state=${c.state})`);
    const dir = c.state === "BREAKOUT_UP" ? 1 : -1;
    if (Math.sign(p.velocity) !== dir) return off("breakout without velocity confirmation");
    return on(dir * Math.min(1, 0.5 + Math.abs(p.velocity) / 2),
      `${c.state} confirmed by velocity=${p.velocity.toFixed(2)}`);
  }
}

class MomentumScalpSkill {
  constructor() { this.name = "MomentumScalpSkill"; this.weight = 0.7; }
  evaluate(ctx) {
    const p = ctx.physics;
    if (!p) return off("no physics data");
    if (Math.abs(p.velocity) < 0.5 || Math.sign(p.acceleration) !== Math.sign(p.velocity))
      return off(`velocity=${p.velocity.toFixed(2)} accel=${p.acceleration.toFixed(2)} not aligned`);
    return on(Math.sign(p.velocity) * Math.min(1, Math.abs(p.velocity)),
      `momentum aligned v=${p.velocity.toFixed(2)} a=${p.acceleration.toFixed(2)} energy=${p.energy.toFixed(2)}`);
  }
}

class GridRecoverySkill {
  constructor() { this.name = "GridRecoverySkill"; this.weight = 0.6; }
  /**
   * Only supports a grid ADD to a losing basket when the spring is stretched
   * in the basket's favour-to-come (price far against basket = stretched
   * toward reversion) AND the council is not opposed. It never forces adds:
   * the orchestrator still requires the normal grid-step condition.
   */
  evaluate(ctx) {
    const p = ctx.physics;
    if (!p || !ctx.baskets) return off("no basket context");
    const losing = ["buy", "sell"].filter(s => (ctx.baskets[s]?.pnl ?? 0) < 0 && (ctx.baskets[s]?.trades ?? 0) > 0);
    if (!losing.length) return off("no losing basket to recover");
    for (const side of losing) {
      const stretchedFor = side === "buy" ? p.spring < -1.2 : p.spring > 1.2;
      const councilOk = ctx.councilScore == null ||
        (side === "buy" ? ctx.councilScore > -0.45 : ctx.councilScore < 0.45);
      if (stretchedFor && councilOk)
        return on(side === "buy" ? 0.5 : -0.5,
          `recovery add supported for ${side}: spring=${p.spring.toFixed(2)} council not opposed`,
          { recoverySide: side });
    }
    return off(`losing basket but spring=${p.spring.toFixed(2)} / council condition unmet`);
  }
}

class VolatilityGuardSkill {
  constructor() { this.name = "VolatilityGuardSkill"; this.weight = 0; } // guard, not a vote
  evaluate(ctx) {
    const p = ctx.physics;
    if (!p) return off("no physics data");
    if (p.energy < 1.5) return off(`energy=${p.energy.toFixed(2)} normal`);
    // High kinetic energy: widen grid steps, shrink lots. Never a direction vote.
    return on(0, `high energy=${p.energy.toFixed(2)} -> widen step, reduce size`,
      { stepMultiplier: Math.min(2.5, 1 + (p.energy - 1.5) * 0.5),
        lotScale: Math.max(0.4, 1.5 / p.energy) });
  }
}

class SessionTimingSkill {
  constructor() { this.name = "SessionTimingSkill"; this.weight = 0; }
  evaluate(ctx) {
    if (ctx.sessionOk == null) return off("no session context");
    return ctx.sessionOk
      ? on(0, `inside killzone (${ctx.sessionName || "SESSION"})`, { lotScale: 1 })
      : on(0, "off-session: entries already gated by SessionAgent", { lotScale: 0.5 });
  }
}

class PositionSizingSkill {
  constructor() { this.name = "PositionSizingSkill"; this.weight = 0; }
  /** Volatility-targeted sizing: scale <= 1 always (only ever reduces). */
  evaluate(ctx) {
    const m = ctx.math, p = ctx.physics;
    if (!m && !p) return off("no professor data");
    let scale = 1;
    const notes = [];
    if (m && m.edge < 0.35) { scale *= 0.5 + m.edge; notes.push(`weak edge=${m.edge.toFixed(2)}`); }
    if (p && p.energy > 1.2) { scale *= Math.max(0.5, 1.2 / p.energy); notes.push(`energy=${p.energy.toFixed(2)}`); }
    scale = Math.min(1, Math.max(0.25, scale));
    return scale < 1
      ? on(0, `size reduced x${scale.toFixed(2)} (${notes.join(", ")})`, { lotScale: scale })
      : off("statistical edge and energy normal: full configured size");
  }
}

class TrailingLockSkill {
  constructor() { this.name = "TrailingLockSkill"; this.weight = 0; }
  /** Advisory only: flags when a basket peak is worth locking. The actual
   *  trailing exit stays in GridAgent.basketExit (single source of truth). */
  evaluate(ctx) {
    if (!ctx.baskets) return off("no basket context");
    for (const side of ["buy", "sell"]) {
      const b = ctx.baskets[side];
      if (b && b.peak >= (ctx.trailStart ?? 30) && b.pnl > 0 && b.pnl < b.peak)
        return on(0, `${side} basket peak $${b.peak.toFixed(2)} now $${b.pnl.toFixed(2)}: trailing lock armed`,
          { lockSide: side });
    }
    return off("no basket peak to lock");
  }
}

const ALL_SKILLS = [
  TrendFollowingSkill, MeanReversionSkill, BreakoutSkill, MomentumScalpSkill,
  GridRecoverySkill, VolatilityGuardSkill, SessionTimingSkill,
  PositionSizingSkill, TrailingLockSkill,
];

class SkillRegistry {
  constructor(enabled = null) {
    this.skills = ALL_SKILLS.map(S => new S())
      .filter(s => !enabled || enabled.includes(s.name));
  }
  register(skill) { this.skills.push(skill); return this; }
  names() { return this.skills.map(s => s.name); }
  /** Run every skill; return explainable results + aggregates. */
  evaluateAll(ctx) {
    const results = this.skills.map(s => {
      let r;
      try { r = s.evaluate(ctx) || off("no result"); }
      catch (e) { r = off("skill error: " + e.message); }
      return { name: s.name, weight: s.weight ?? 0, ...r, score: clamp(r.score || 0) };
    });
    const voting = results.filter(r => r.active && r.weight > 0);
    const wSum = voting.reduce((a, r) => a + r.weight, 0);
    const vote = wSum > 0 ? clamp(voting.reduce((a, r) => a + r.score * r.weight, 0) / wSum) : 0;
    const lotScale = Math.min(1, ...results.filter(r => r.active && r.lotScale != null).map(r => r.lotScale), 1);
    const stepMultiplier = Math.max(1, ...results.filter(r => r.active && r.stepMultiplier != null).map(r => r.stepMultiplier), 1);
    return {
      results,
      active: results.filter(r => r.active).map(r => r.name),
      vote, lotScale, stepMultiplier,
    };
  }
}

module.exports = {
  SkillRegistry, ALL_SKILLS,
  TrendFollowingSkill, MeanReversionSkill, BreakoutSkill, MomentumScalpSkill,
  GridRecoverySkill, VolatilityGuardSkill, SessionTimingSkill,
  PositionSizingSkill, TrailingLockSkill, clamp,
};
