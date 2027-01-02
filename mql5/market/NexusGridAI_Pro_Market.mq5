// MQL5 Market edition: licensing, activation and delivery are handled by
// MQL5 Market. This file intentionally contains no external license
// check, no DLL import and no web request.
//+------------------------------------------------------------------+
//| NexusGridAI_Pro_Market.mq5                                                  |
//| Multi-agent grid EA v2 "Pro" (original code).                    |
//| v1 agents + Professor Council: Physics (velocity/acceleration/   |
//| spring), Mathematics (regression/R2/z-score/persistence), Chart  |
//| reader (structure/support/resistance/breakout) + skill gates     |
//| (trend, mean-reversion, breakout, volatility guard, sizing cap). |
//| WARNING: never run Pro and v1 on the same symbol+account at the  |
//| same time - two grids will fight. Deploy Pro only when the v1    |
//| baskets are closed/flat, then remove v1 from the chart.          |
//| TEST ON A DEMO ACCOUNT FIRST. Grid trading can lose fast in a    |
//| strong trend; the risk limits below are your protection.         |
//+------------------------------------------------------------------+
#property copyright "Miracle"
#property version   "2.21"
#property description "Multi-agent grid EA: professor council, candle expert and indicator voting with basket risk limits and trailing stop. Test on demo first. Trading involves risk; no profit is guaranteed."
#property strict
#include <Trade\Trade.mqh>

input group "=== Grid ==="
input double InpBaseLot          = 0.01;
input double InpLotMultiplier    = 1.15;   // gentle progression, not martingale
input double InpMaxLotPerTrade   = 0.13;
input int    InpMaxOpenTrades    = 12;
input double InpMaxTotalLots     = 0.75;
input double InpGridStepAtr      = 0.35;   // step = max(min, ATR * this)
input double InpMinGridStep      = 1.20;   // price units ($1.20 on gold)
input group "=== Basket / Cycle ==="
input double InpBasketTarget     = 50.0;   // close side basket at +$
input double InpBasketStop       = 250.0;  // hard basket stop at -$
input double InpTrailStart       = 30.0;
input double InpTrailGivebackPct = 35.0;
input double InpCycleTarget      = 5000.0; // grid target, then bank & restart
input group "=== Risk ==="
input double InpDailyLossPct     = 3.0;
input double InpMaxDrawdownPct   = 10.0;
input double InpMaxSpreadPrice   = 0.45;   // reject entries above this spread
input group "=== Regime ==="
input int    InpEmaFast          = 20;
input int    InpEmaSlow          = 50;
input int    InpAtrPeriod        = 14;
input double InpHighVolAtrPct    = 0.25;   // ATR/price % above this = pause
input group "=== Sessions (SERVER time - adjust to your broker) ==="
input bool   InpUseSessions      = true;
input int    InpLondonStartHour  = 10;
input int    InpLondonEndHour    = 14;
input int    InpNewYorkStartHour = 16;
input int    InpNewYorkEndHour   = 20;
input group "=== Per-position Trailing Stop Loss ==="
input bool   InpUseTrailingSL        = true;
input double InpTrailActivatePoints  = 3000; // profit points before trailing starts (0=off)
input double InpTrailActivateUSD     = 0.0;  // alternative: profit $ per position (0=off)
input double InpTrailDistancePoints  = 1500; // SL distance behind current price
input double InpTrailStepPoints      = 200;  // min improvement before modifying SL
input int    InpTrailCheckSeconds    = 1;    // throttle checks (anti-spam modifies)
input group "=== Lot-raise safety guard ==="
input double InpLotRaiseMinEquity    = 1000.0; // base lot >0.01 only at/above this equity
input double InpMinFreeMarginPct     = 50.0;   // free margin after order >= this % of equity
input group "=== Professors + Skills ==="
input bool   InpUseProfessors         = true;
input bool   InpUseSkills             = true;
input double InpCouncilBlockThreshold = 0.45; // |council| beyond this blocks opposed side
input double InpWeightPhysics         = 0.35;
input double InpWeightMath            = 0.35;
input double InpWeightChart           = 0.30;
input group "=== Pro strategies + famous indicators (voting) ==="
input bool   InpUseProStrategies      = true;  // EMA/SMA/RSI/MACD/Stoch/BB/ATR/VWAP/ADX/Ichimoku/Fib/Pivot/Volume/S-R
input double InpProStrategyWeight     = 0.35;  // blend weight vs professor council
input int    InpRsiPeriod             = 14;
input int    InpStochPeriod           = 14;
input int    InpAdxPeriod             = 14;
input int    InpBollingerPeriod       = 20;
input group "=== General ==="
input long   InpMagic            = 260104; // distinct from v1 (260102/260103)
input int    InpSlippagePoints   = 30;

CTrade trade;
int    hEmaFast, hEmaSlow, hAtr, hSmaFast, hSmaSlow, hRsi, hMacd, hStoch, hBands, hAdx, hIchimoku;
double peakBasket[2] = {0.0, 0.0};       // 0=buy 1=sell
double peakEquity = 0.0;
double dayStartEquity = 0.0;
double cycleStartBalance = 0.0;
int    currentDay = -1;
int    cycles = 0;
bool   halted = false;
datetime lastPanel = 0;
// Professor council state (updated every tick before entries)
double gPhysScore = 0.0, gMathScore = 0.0, gChartScore = 0.0, gCouncil = 0.0;
double gVelocity = 0.0, gAccel = 0.0, gSpring = 0.0, gEnergy = 0.0;
double gStepMult = 1.0, gLotScale = 1.0;
string gVerdict = "NEUTRAL";
double gProScore = 0.0; // famous-indicator voting score [-1,1]

//+------------------------------------------------------------------+
int OnInit()
{
   trade.SetExpertMagicNumber(InpMagic);
   trade.SetDeviationInPoints(InpSlippagePoints);
   hEmaFast = iMA(_Symbol, PERIOD_M1, InpEmaFast, 0, MODE_EMA, PRICE_CLOSE);
   hEmaSlow = iMA(_Symbol, PERIOD_M1, InpEmaSlow, 0, MODE_EMA, PRICE_CLOSE);
   hAtr     = iATR(_Symbol, PERIOD_M1, InpAtrPeriod);
   hSmaFast = iMA(_Symbol, PERIOD_M1, 20, 0, MODE_SMA, PRICE_CLOSE);
   hSmaSlow = iMA(_Symbol, PERIOD_M1, 50, 0, MODE_SMA, PRICE_CLOSE);
   hRsi     = iRSI(_Symbol, PERIOD_M1, InpRsiPeriod, PRICE_CLOSE);
   hMacd    = iMACD(_Symbol, PERIOD_M1, 12, 26, 9, PRICE_CLOSE);
   hStoch   = iStochastic(_Symbol, PERIOD_M1, InpStochPeriod, 3, 3, MODE_SMA, STO_LOWHIGH);
   hBands   = iBands(_Symbol, PERIOD_M1, InpBollingerPeriod, 0, 2.0, PRICE_CLOSE);
   hAdx     = iADX(_Symbol, PERIOD_M1, InpAdxPeriod);
   hIchimoku= iIchimoku(_Symbol, PERIOD_M1, 9, 26, 52);
   if(hEmaFast == INVALID_HANDLE || hEmaSlow == INVALID_HANDLE || hAtr == INVALID_HANDLE)
      return INIT_FAILED;
   peakEquity = AccountInfoDouble(ACCOUNT_EQUITY);
   dayStartEquity = peakEquity;
   cycleStartBalance = AccountInfoDouble(ACCOUNT_BALANCE);
   CreateCloseAllButton();
   return INIT_SUCCEEDED;
}

void OnDeinit(const int reason)
{
   ObjectDelete(0, "NEXUS_CLOSE_ALL");
   Comment("");
}

void CreateCloseAllButton()
{
   if(ObjectFind(0, "NEXUS_CLOSE_ALL") >= 0) return;
   ObjectCreate(0, "NEXUS_CLOSE_ALL", OBJ_BUTTON, 0, 0, 0);
   ObjectSetInteger(0, "NEXUS_CLOSE_ALL", OBJPROP_XDISTANCE, 10);
   ObjectSetInteger(0, "NEXUS_CLOSE_ALL", OBJPROP_YDISTANCE, 30);
   ObjectSetInteger(0, "NEXUS_CLOSE_ALL", OBJPROP_XSIZE, 130);
   ObjectSetInteger(0, "NEXUS_CLOSE_ALL", OBJPROP_YSIZE, 28);
   ObjectSetString(0, "NEXUS_CLOSE_ALL", OBJPROP_TEXT, "CLOSE ALL");
   ObjectSetInteger(0, "NEXUS_CLOSE_ALL", OBJPROP_BGCOLOR, clrFireBrick);
   ObjectSetInteger(0, "NEXUS_CLOSE_ALL", OBJPROP_COLOR, clrWhite);
}

void OnChartEvent(const int id, const long &lparam, const double &dparam, const string &sparam)
{
   if(id == CHARTEVENT_OBJECT_CLICK && sparam == "NEXUS_CLOSE_ALL")
   {
      CloseAll("MANUAL");
      ObjectSetInteger(0, "NEXUS_CLOSE_ALL", OBJPROP_STATE, false);
   }
}

//+------------------------------------------------------------------+
//| Basket helpers                                                   |
//+------------------------------------------------------------------+
bool IsOurs()
{
   return PositionGetString(POSITION_SYMBOL) == _Symbol &&
          PositionGetInteger(POSITION_MAGIC) == InpMagic;
}

int CountSide(const ENUM_POSITION_TYPE type)
{
   int n = 0;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      if(!PositionSelectByTicket(PositionGetTicket(i))) continue;
      if(IsOurs() && (ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE) == type) n++;
   }
   return n;
}

double BasketPnl(const ENUM_POSITION_TYPE type)
{
   double pnl = 0.0;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      if(!PositionSelectByTicket(PositionGetTicket(i))) continue;
      if(IsOurs() && (ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE) == type)
         pnl += PositionGetDouble(POSITION_PROFIT) + PositionGetDouble(POSITION_SWAP);
   }
   return pnl;
}

double TotalLots()
{
   double lots = 0.0;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      if(!PositionSelectByTicket(PositionGetTicket(i))) continue;
      if(IsOurs()) lots += PositionGetDouble(POSITION_VOLUME);
   }
   return lots;
}

int TotalOpen()
{
   return CountSide(POSITION_TYPE_BUY) + CountSide(POSITION_TYPE_SELL);
}

// Furthest entry against us: lowest buy entry / highest sell entry.
double ExtremeEntry(const ENUM_POSITION_TYPE type)
{
   double extreme = (type == POSITION_TYPE_BUY) ? DBL_MAX : 0.0;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      if(!PositionSelectByTicket(PositionGetTicket(i))) continue;
      if(!IsOurs() || (ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE) != type) continue;
      double entry = PositionGetDouble(POSITION_PRICE_OPEN);
      if(type == POSITION_TYPE_BUY)  extreme = MathMin(extreme, entry);
      else                           extreme = MathMax(extreme, entry);
   }
   return extreme;
}

void CloseSide(const ENUM_POSITION_TYPE type, const string reason)
{
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      ulong ticket = PositionGetTicket(i);
      if(!PositionSelectByTicket(ticket)) continue;
      if(IsOurs() && (ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE) == type)
         trade.PositionClose(ticket);
   }
   peakBasket[type == POSITION_TYPE_BUY ? 0 : 1] = 0.0;
   Print("NexusGridAI close side ", EnumToString(type), " reason=", reason);
}

void CloseAll(const string reason)
{
   CloseSide(POSITION_TYPE_BUY, reason);
   CloseSide(POSITION_TYPE_SELL, reason);
}

double NormalizeLot(double lots)
{
   double minLot = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN);
   double maxLot = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MAX);
   double step   = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP);
   lots = MathMax(minLot, MathMin(maxLot, lots));
   if(step > 0) lots = MathFloor(lots / step) * step;
   return NormalizeDouble(lots, 2);
}

bool InSession()
{
   if(!InpUseSessions) return true;
   MqlDateTime dt;
   TimeToStruct(TimeCurrent(), dt);
   int h = dt.hour;
   return (h >= InpLondonStartHour && h < InpLondonEndHour) ||
          (h >= InpNewYorkStartHour && h < InpNewYorkEndHour);
}

double IndicatorValue(const int handle)
{
   double buf[];
   if(CopyBuffer(handle, 0, 0, 1, buf) < 1) return 0.0;
   return buf[0];
}


//+------------------------------------------------------------------+
//| Professor Council + skill gates (MQL5 mirror of src/agents.js)   |
//| Scores in [-1,1], positive = bullish. Council can only block a   |
//| side, widen the grid step (>=1) or shrink lots (<=1).            |
//+------------------------------------------------------------------+
double ClampD(const double v, const double lo, const double hi)
{ return MathMax(lo, MathMin(hi, v)); }


double BufVal(const int handle, const int buffer, const int shift = 0)
{
   if(handle == INVALID_HANDLE) return EMPTY_VALUE;
   double v[]; ArraySetAsSeries(v, true);
   if(CopyBuffer(handle, buffer, shift, 1, v) < 1) return EMPTY_VALUE;
   return v[0];
}
// Famous-indicator voting agents: each casts [-1,1], none decides alone.
// EMA/SMA trend, RSI, MACD, Stochastic, Bollinger, ATR guard, VWAP approx,
// ADX strength, Ichimoku cloud, Fibonacci zone, Pivot, Volume, support/resistance.
double ComputeProScore(const double bid, const double atr,
                       const double closes[], const double highs[], const double lows[])
{
   if(!InpUseProStrategies || atr <= 0) return 0.0;
   double vote = 0.0, weight = 0.0;
   double emaF = BufVal(hEmaFast, 0), emaS = BufVal(hEmaSlow, 0);
   if(emaF != EMPTY_VALUE && emaS != EMPTY_VALUE)
   { vote += 1.1 * ClampD((emaF - emaS) / atr * 0.8 + (bid > emaF ? 0.2 : -0.2), -1, 1); weight += 1.1; }
   double smaF = BufVal(hSmaFast, 0), smaS = BufVal(hSmaSlow, 0);
   if(smaF != EMPTY_VALUE && smaS != EMPTY_VALUE)
   { vote += 0.9 * ClampD((smaF - smaS) / atr * 0.8 + (bid > smaF ? 0.2 : -0.2), -1, 1); weight += 0.9; }
   double rsi = BufVal(hRsi, 0);
   if(rsi != EMPTY_VALUE)
   { double v = (rsi > 70) ? -0.6 : (rsi < 30) ? 0.6 : ClampD((rsi - 50) / 60.0, -1, 1);
     vote += 0.7 * v; weight += 0.7; }
   double macdMain = BufVal(hMacd, 0), macdSig = BufVal(hMacd, 1);
   if(macdMain != EMPTY_VALUE && macdSig != EMPTY_VALUE)
   { vote += 0.8 * ClampD((macdMain - macdSig) / (atr * 0.5), -1, 1); weight += 0.8; }
   double stochK = BufVal(hStoch, 0);
   if(stochK != EMPTY_VALUE)
   { double v = (stochK > 80) ? -0.55 : (stochK < 20) ? 0.55 : ClampD((stochK - 50) / 70.0, -1, 1);
     vote += 0.7 * v; weight += 0.7; }
   double bbUp = BufVal(hBands, 1), bbLo = BufVal(hBands, 2), bbMid = BufVal(hBands, 0);
   if(bbUp != EMPTY_VALUE && bbLo != EMPTY_VALUE && bbMid != EMPTY_VALUE)
   { double v = (bid > bbUp) ? -0.55 : (bid < bbLo) ? 0.55
                : ClampD((bid - bbMid) / MathMax(bbUp - bbMid, 1e-9), -1, 1) * 0.4;
     vote += 0.7 * v; weight += 0.7; }
   // ATR volatility guard: extreme ATR = stand aside (vote 0, still counted)
   { double v = (atr > MathAbs(bid) * 0.0025) ? 0.0 : ((emaF >= emaS) ? 0.18 : -0.18);
     vote += 0.5 * v; weight += 0.5; }
   // VWAP approximation over last 60 bars (tick volume weighted typical price)
   {
      long vols[]; ArraySetAsSeries(vols, true);
      double pv = 0.0, tv = 0.0;
      if(CopyTickVolume(_Symbol, PERIOD_M1, 0, 60, vols) >= 40)
      {
         for(int i = 0; i < 60; i++)
         { double v = (double)MathMax(vols[i], 1);
           pv += (highs[i] + lows[i] + closes[i]) / 3.0 * v; tv += v; }
         if(tv > 0) { vote += 0.9 * ClampD((bid - pv / tv) / atr * 0.7, -1, 1); weight += 0.9; }
         double avgVol = tv / 60.0;
         if(avgVol > 0 && vols[0] > avgVol * 1.3)
         { double dir = (closes[0] > closes[1]) ? 1.0 : -1.0;
           vote += 0.7 * dir * MathMin(1.0, vols[0] / avgVol - 1.0); weight += 0.7; }
      }
   }
   double adx = BufVal(hAdx, 0), plusDI = BufVal(hAdx, 1), minusDI = BufVal(hAdx, 2);
   if(adx != EMPTY_VALUE && plusDI != EMPTY_VALUE && minusDI != EMPTY_VALUE && adx >= 20)
   { vote += 0.9 * ((plusDI > minusDI) ? 1.0 : -1.0) * MathMin(1.0, adx / 50.0); weight += 0.9; }
   double tenkan = BufVal(hIchimoku, 0), kijun = BufVal(hIchimoku, 1);
   double senA = BufVal(hIchimoku, 2), senB = BufVal(hIchimoku, 3);
   if(tenkan != EMPTY_VALUE && kijun != EMPTY_VALUE && senA != EMPTY_VALUE && senB != EMPTY_VALUE)
   { double top = MathMax(senA, senB), bot = MathMin(senA, senB);
     double v = (bid > top) ? 0.7 : (bid < bot) ? -0.7 : ClampD((tenkan - kijun) / atr, -1, 1);
     vote += 1.0 * v; weight += 1.0; }
   // Fibonacci zone + Pivot + support/resistance from recent range
   {
      double hi = highs[ArrayMaximum(highs)], lo = lows[ArrayMinimum(lows)];
      double range = hi - lo;
      if(range > 0)
      {
         double ratios[5] = {0.236, 0.382, 0.5, 0.618, 0.786};
         double best = 1e18;
         for(int i = 0; i < 5; i++) best = MathMin(best, MathAbs(bid - (hi - range * ratios[i])));
         if(best < atr * 0.5)
         { vote += 0.6 * ((emaF >= emaS) ? 0.45 : -0.45); weight += 0.6; }
      }
      double pivot = (highs[1] + lows[1] + closes[1]) / 3.0;
      vote += 0.6 * ClampD((bid - pivot) / atr * 0.6, -1, 1); weight += 0.6;
      if(MathAbs(bid - lo) < atr * 0.5) { vote += 1.0 * 0.65; weight += 1.0; }
      else if(MathAbs(bid - hi) < atr * 0.5) { vote += 1.0 * -0.65; weight += 1.0; }
   }
   return (weight > 0) ? ClampD(vote / weight, -1.0, 1.0) : 0.0;
}

void ComputeCouncil(const double bid, const double emaSlow, const double atr)
{
   gStepMult = 1.0; gLotScale = 1.0;
   if(!InpUseProfessors || atr <= 0) { gCouncil = 0.0; gVerdict = "OFF"; return; }
   double closes[], highs[], lows[];
   ArraySetAsSeries(closes, true); ArraySetAsSeries(highs, true); ArraySetAsSeries(lows, true);
   if(CopyClose(_Symbol, PERIOD_M1, 0, 60, closes) < 40) return;
   if(CopyHigh(_Symbol, PERIOD_M1, 0, 60, highs) < 40) return;
   if(CopyLow(_Symbol, PERIOD_M1, 0, 60, lows) < 40) return;

   //--- Physics professor: velocity, acceleration, energy, spring
   gVelocity = (closes[0] - closes[5]) / (5.0 * atr);
   double velPrev = (closes[5] - closes[10]) / (5.0 * atr);
   gAccel = gVelocity - velPrev;
   gEnergy = MathSqrt(gVelocity * gVelocity + 4.0 * gAccel * gAccel);
   gSpring = (bid - emaSlow) / atr;
   gPhysScore = MathTanh(2.2 * gVelocity + 3.0 * gAccel - 0.45 * MathTanh(gSpring / 2.5));

   //--- Math professor: regression slope + R2 + z-score on 30 closes
   int n = 30;
   double mx = (n - 1) / 2.0, my = 0.0;
   for(int i = 0; i < n; i++) my += closes[n - 1 - i];
   my /= n;
   double sxy = 0.0, sxx = 0.0, syy = 0.0;
   for(int i = 0; i < n; i++)
   {
      double y = closes[n - 1 - i];
      sxy += (i - mx) * (y - my); sxx += (i - mx) * (i - mx); syy += (y - my) * (y - my);
   }
   double slope = (sxx > 0) ? sxy / sxx : 0.0;
   double r2 = (sxx > 0 && syy > 0) ? MathMin(1.0, sxy * sxy / (sxx * syy)) : 0.0;
   double sd = MathSqrt(syy / n);
   double z = (sd > 0) ? (closes[0] - my) / sd : 0.0;
   double slopeScore = MathTanh(3.0 * slope / atr);
   // Variance-ratio persistence VR(5)
   double m1 = 0.0, m5 = 0.0; int c1 = 0, c5 = 0;
   for(int i = 0; i < n - 1; i++) { m1 += closes[i] - closes[i + 1]; c1++; }
   for(int i = 0; i < n - 5; i++) { m5 += closes[i] - closes[i + 5]; c5++; }
   m1 /= MathMax(1, c1); m5 /= MathMax(1, c5);
   double v1 = 0.0, v5 = 0.0;
   for(int i = 0; i < n - 1; i++) v1 += MathPow(closes[i] - closes[i + 1] - m1, 2);
   for(int i = 0; i < n - 5; i++) v5 += MathPow(closes[i] - closes[i + 5] - m5, 2);
   v1 /= MathMax(1, c1); v5 /= MathMax(1, c5);
   double vr = (v1 > 0) ? v5 / (5.0 * v1) : 1.0;
   double persistence = ClampD(0.5 + (vr - 1.0) * 0.5, 0.0, 1.0);
   double edge = ClampD(0.55 * r2 + 0.45 * MathAbs(slopeScore) * persistence, 0.0, 1.0);
   gMathScore = ClampD(slopeScore * (0.4 + 0.6 * r2)
                       - MathTanh(z / 2.0) * 0.3 * (1.0 - persistence), -1.0, 1.0);
   double mathLotScale = MathMin(1.0, 0.4 + 0.6 * edge);

   //--- Chart reader: last two swing highs/lows (fractal, series arrays)
   double sh1 = 0.0, sh2 = 0.0, sl1 = 0.0, sl2 = 0.0; // 1 = most recent
   double priorRes = 0.0, priorSup = DBL_MAX;
   for(int i = 2; i < 58; i++)
   {
      if(highs[i] > highs[i-1] && highs[i] > highs[i-2] && highs[i] >= highs[i+1] && highs[i] >= highs[i+2])
      {
         priorRes = MathMax(priorRes, highs[i]);
         if(sh1 == 0.0) sh1 = highs[i]; else if(sh2 == 0.0) sh2 = highs[i];
      }
      if(lows[i] < lows[i-1] && lows[i] < lows[i-2] && lows[i] <= lows[i+1] && lows[i] <= lows[i+2])
      {
         priorSup = MathMin(priorSup, lows[i]);
         if(sl1 == 0.0) sl1 = lows[i]; else if(sl2 == 0.0) sl2 = lows[i];
      }
   }
   double structScore = 0.0;
   if(sh2 > 0 && sl2 > 0 && sl2 < DBL_MAX)
   {
      if(sh1 > sh2 && sl1 > sl2) structScore = 0.7;        // HH + HL
      else if(sh1 < sh2 && sl1 < sl2) structScore = -0.7;  // LH + LL
      else if(sh1 > sh2 || sl1 > sl2) structScore = 0.3;
      else if(sh1 < sh2 || sl1 < sl2) structScore = -0.3;
   }
   double breakScore = 0.0;
   if(priorRes > 0 && bid > priorRes + 0.1 * atr && closes[1] <= priorRes + 0.1 * atr) breakScore = 0.6;
   else if(priorSup < DBL_MAX && bid < priorSup - 0.1 * atr && closes[1] >= priorSup - 0.1 * atr) breakScore = -0.6;
   gChartScore = ClampD(structScore * 0.6 + breakScore * 0.5, -1.0, 1.0);

   //--- Skill gates (core mirror): trend / mean-reversion / breakout votes,
   //    volatility guard (step/lot), sizing cap (only reduces).
   double skillVote = 0.0, skillWeight = 0.0;
   if(InpUseSkills)
   {
      if(MathAbs(slopeScore) >= 0.25 && r2 >= 0.35) // TrendFollowingSkill
      { skillVote += 1.0 * ClampD(0.7 * slopeScore + 0.3 * gChartScore, -1.0, 1.0); skillWeight += 1.0; }
      if(MathAbs(gSpring) >= 1.2 && MathAbs(z) >= 1.5 && persistence <= 0.65) // MeanReversionSkill
      { double sgn = (gSpring > 0) ? -1.0 : 1.0;
        skillVote += 0.9 * sgn * MathMin(1.0, MathAbs(gSpring) / 3.0); skillWeight += 0.9; }
      if(breakScore != 0.0 && ((breakScore > 0 && gVelocity > 0) || (breakScore < 0 && gVelocity < 0))) // BreakoutSkill
      { skillVote += 0.8 * ((breakScore > 0) ? 1.0 : -1.0); skillWeight += 0.8; }
      if(gEnergy >= 1.5) // VolatilityGuardSkill
      {
         gStepMult = MathMax(gStepMult, MathMin(2.5, 1.0 + (gEnergy - 1.5) * 0.5));
         gLotScale = MathMin(gLotScale, MathMax(0.4, 1.5 / gEnergy));
      }
      // PositionSizingSkill: volatility/edge-targeted, capped at 1
      gLotScale = MathMin(gLotScale, mathLotScale);
      if(gEnergy > 1.2) gLotScale = MathMin(gLotScale, MathMax(0.5, 1.2 / gEnergy));
   }
   if(gEnergy > 1.5)
      gStepMult = MathMax(gStepMult, MathMin(2.5, 1.0 + (gEnergy - 1.5) * 0.5));

   double wSum = InpWeightPhysics + InpWeightMath + InpWeightChart;
   double prof = (wSum > 0)
      ? (gPhysScore * InpWeightPhysics + gMathScore * InpWeightMath + gChartScore * InpWeightChart) / wSum
      : 0.0;
   if(skillWeight > 0)
      gCouncil = ClampD(prof * 0.65 + (skillVote / skillWeight) * 0.35, -1.0, 1.0);
   else
      gCouncil = ClampD(prof, -1.0, 1.0);
   gProScore = ComputeProScore(bid, atr, closes, highs, lows);
   if(InpUseProStrategies)
   {
      double pw = ClampD(InpProStrategyWeight, 0.0, 0.8);
      gCouncil = ClampD(gCouncil * (1.0 - pw) + gProScore * pw, -1.0, 1.0);
   }
   gVerdict = (gCouncil > 0.45) ? "BULLISH" : (gCouncil < -0.45) ? "BEARISH"
            : (gCouncil > 0.15) ? "LEAN_BULLISH" : (gCouncil < -0.15) ? "LEAN_BEARISH" : "NEUTRAL";
}

bool CouncilAllows(const ENUM_POSITION_TYPE type)
{
   if(!InpUseProfessors) return true;
   // Physics veto: strong acceleration against the side
   if(type == POSITION_TYPE_BUY  && gAccel < -0.05 && gVelocity < -0.2) return false;
   if(type == POSITION_TYPE_SELL && gAccel >  0.05 && gVelocity >  0.2) return false;
   if(type == POSITION_TYPE_BUY)  return gCouncil > -InpCouncilBlockThreshold;
   return gCouncil < InpCouncilBlockThreshold;
}

//+------------------------------------------------------------------+
//| Per-position trailing SL: only moves in profit direction, only  |
//| after activation, respects broker stops/freeze levels, and only |
//| modifies when improvement >= step (no modify spam).             |
//+------------------------------------------------------------------+
datetime lastTrailCheck = 0;
void ManageTrailingStops(const double bid, const double ask)
{
   if(!InpUseTrailingSL) return;
   if(TimeCurrent() - lastTrailCheck < InpTrailCheckSeconds) return;
   lastTrailCheck = TimeCurrent();
   double point = SymbolInfoDouble(_Symbol, SYMBOL_POINT);
   if(point <= 0) return;
   long stopsPts  = SymbolInfoInteger(_Symbol, SYMBOL_TRADE_STOPS_LEVEL);
   long freezePts = SymbolInfoInteger(_Symbol, SYMBOL_TRADE_FREEZE_LEVEL);
   double minDist = MathMax((double)stopsPts, (double)freezePts) * point;
   double distance = MathMax(InpTrailDistancePoints * point, minDist + point);
   double step = MathMax(InpTrailStepPoints * point, point);
   int digits = (int)SymbolInfoInteger(_Symbol, SYMBOL_DIGITS);

   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      ulong ticket = PositionGetTicket(i);
      if(!PositionSelectByTicket(ticket) || !IsOurs()) continue;
      ENUM_POSITION_TYPE type = (ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE);
      double entry = PositionGetDouble(POSITION_PRICE_OPEN);
      double sl    = PositionGetDouble(POSITION_SL);
      double tp    = PositionGetDouble(POSITION_TP);
      double profit = PositionGetDouble(POSITION_PROFIT) + PositionGetDouble(POSITION_SWAP);
      double profitPts = (type == POSITION_TYPE_BUY) ? (bid - entry) / point
                                                     : (entry - ask) / point;
      bool activated = (InpTrailActivatePoints > 0 && profitPts >= InpTrailActivatePoints) ||
                       (InpTrailActivateUSD > 0 && profit >= InpTrailActivateUSD);
      if(!activated) continue;

      double newSL = 0.0;
      if(type == POSITION_TYPE_BUY)
      {
         newSL = NormalizeDouble(bid - distance, digits);
         if(newSL > bid - minDist) continue;              // too close to price
         if(sl > 0 && newSL <= sl + step) continue;       // no meaningful improvement
      }
      else
      {
         newSL = NormalizeDouble(ask + distance, digits);
         if(newSL < ask + minDist) continue;
         if(sl > 0 && newSL >= sl - step) continue;
      }
      if(newSL <= 0) continue;
      if(!trade.PositionModify(ticket, newSL, tp))
         Print("NexusGridAI trailing SL modify failed ticket=", ticket,
               " retcode=", trade.ResultRetcode(), " ", trade.ResultRetcodeDescription());
   }
}

//+------------------------------------------------------------------+
void OnTick()
{
   double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   if(bid <= 0 || ask <= 0) return;
   double spreadPrice = ask - bid;
   double equity = AccountInfoDouble(ACCOUNT_EQUITY);
   double balance = AccountInfoDouble(ACCOUNT_BALANCE);

   MqlDateTime dt;
   TimeToStruct(TimeCurrent(), dt);
   if(dt.day_of_year != currentDay)
   {
      currentDay = dt.day_of_year;
      dayStartEquity = equity;
      halted = false; // new day, risk budget resets (review before live use)
   }
   peakEquity = MathMax(peakEquity, equity);

   //--- 1) Basket exits (always, even off-session)
   ENUM_POSITION_TYPE types[2] = {POSITION_TYPE_BUY, POSITION_TYPE_SELL};
   for(int s = 0; s < 2; s++)
   {
      if(CountSide(types[s]) == 0) continue;
      double pnl = BasketPnl(types[s]);
      peakBasket[s] = MathMax(peakBasket[s], pnl);
      if(pnl >= InpBasketTarget)                    CloseSide(types[s], "BASKET_TARGET");
      else if(pnl <= -InpBasketStop)                CloseSide(types[s], "BASKET_STOP");
      else if(peakBasket[s] >= InpTrailStart &&
              pnl <= peakBasket[s] * (1.0 - InpTrailGivebackPct / 100.0))
                                                      CloseSide(types[s], "TRAILING_LOCK");
   }

   //--- 2) Cycle target: bank profit and restart the grid
   if(balance - cycleStartBalance >= InpCycleTarget)
   {
      CloseAll("CYCLE_TARGET");
      cycles++;
      cycleStartBalance = AccountInfoDouble(ACCOUNT_BALANCE);
   }

   //--- 3) Risk kill switch
   double drawdownPct = (peakEquity > 0) ? (peakEquity - equity) / peakEquity * 100.0 : 0.0;
   double dailyLossPct = (dayStartEquity > 0) ? (dayStartEquity - equity) / dayStartEquity * 100.0 : 0.0;
   if(!halted && (drawdownPct >= InpMaxDrawdownPct || dailyLossPct >= InpDailyLossPct))
   {
      halted = true;
      CloseAll("KILL_SWITCH");
      Print("NexusGridAI HALTED drawdown%=", drawdownPct, " dailyLoss%=", dailyLossPct);
   }

   //--- Per-position trailing stop loss (independent of basket trailing lock)
   ManageTrailingStops(bid, ask);

   //--- Professor council re-studies the chart every tick
   ComputeCouncil(bid, IndicatorValue(hEmaSlow), IndicatorValue(hAtr));

   //--- Panel (once per second)
   if(TimeCurrent() != lastPanel)
   {
      lastPanel = TimeCurrent();
      double cycleProgress = balance - cycleStartBalance;
      Comment(StringFormat(
         "NEXUS GRID AI PRO  %s  %s\nGrid net (cycle): $%.2f / target $%.2f   cycles: %d\n"
         "Equity: $%.2f  Balance: $%.2f  Drawdown: %.2f%%\n"
         "Open: %d trades  %.2f lots   Spread: %.2f\n"
         "Buy grid: %d trades  $%.2f\nSell grid: %d trades  $%.2f\n"
         "Professors: Physics %.2f  Math %.2f  Chart %.2f\n"
         "Council: %.2f [%s]  ProInd: %.2f  stepX%.2f lotX%.2f",
         _Symbol, halted ? "[HALTED]" : "[TRACKING]",
         cycleProgress, InpCycleTarget, cycles,
         equity, balance, drawdownPct,
         TotalOpen(), TotalLots(), spreadPrice,
         CountSide(POSITION_TYPE_BUY), BasketPnl(POSITION_TYPE_BUY),
         CountSide(POSITION_TYPE_SELL), BasketPnl(POSITION_TYPE_SELL),
         gPhysScore, gMathScore, gChartScore, gCouncil, gVerdict, gProScore, gStepMult, gLotScale));
   }

   if(halted) return;

   //--- 4) Session + spread gates
   if(!InSession()) return;
   if(spreadPrice > InpMaxSpreadPrice) return;

   //--- 5) Regime gate: the upgrade over blind buy+sell grid
   double emaFast = IndicatorValue(hEmaFast);
   double emaSlow = IndicatorValue(hEmaSlow);
   double atr = IndicatorValue(hAtr);
   if(emaFast <= 0 || emaSlow <= 0 || atr <= 0) return;
   if(atr / bid * 100.0 > InpHighVolAtrPct) return; // high volatility: pause
   double gap = (emaFast - emaSlow) / bid;
   bool allowBuy  = gap > -0.0006;   // range or uptrend
   bool allowSell = gap <  0.0006;   // range or downtrend
   if(gap > 0.0006)  allowSell = false;
   if(gap < -0.0006) allowBuy  = false;

   //--- 6) Grid entries
   double step = MathMax(InpMinGridStep, atr * InpGridStepAtr) * gStepMult;
   TryOpen(POSITION_TYPE_BUY,  allowBuy && CouncilAllows(POSITION_TYPE_BUY),  ask, step);
   TryOpen(POSITION_TYPE_SELL, allowSell && CouncilAllows(POSITION_TYPE_SELL), bid, step);
}

void TryOpen(const ENUM_POSITION_TYPE type, const bool allowed, const double price, const double step)
{
   if(!allowed) return;
   if(TotalOpen() >= InpMaxOpenTrades) return;
   int count = CountSide(type);
   bool add = (count == 0);
   if(!add)
   {
      double extreme = ExtremeEntry(type);
      if(type == POSITION_TYPE_BUY)  add = (price <= extreme - step);
      else                           add = (price >= extreme + step);
   }
   if(!add) return;
   double baseLot = InpBaseLot;
   // Lot-raise guard: a raised base lot is refused on small accounts.
   if(baseLot > 0.01 && AccountInfoDouble(ACCOUNT_EQUITY) < InpLotRaiseMinEquity)
      baseLot = 0.01;
   double lots = NormalizeLot(MathMin(InpMaxLotPerTrade,
                               baseLot * MathPow(InpLotMultiplier, count) * gLotScale));
   if(TotalLots() + lots > InpMaxTotalLots) return;
   // Margin guard: estimated margin must leave the required free-margin buffer.
   double marginNeeded = 0.0;
   ENUM_ORDER_TYPE orderType = (type == POSITION_TYPE_BUY) ? ORDER_TYPE_BUY : ORDER_TYPE_SELL;
   if(OrderCalcMargin(orderType, _Symbol, lots, price, marginNeeded))
   {
      double equityNow = AccountInfoDouble(ACCOUNT_EQUITY);
      double freeAfter = AccountInfoDouble(ACCOUNT_MARGIN_FREE) - marginNeeded;
      if(equityNow > 0 && freeAfter < equityNow * InpMinFreeMarginPct / 100.0) return;
   }
   bool ok = (type == POSITION_TYPE_BUY)
      ? trade.Buy(lots, _Symbol, 0, 0, 0, "NexusGridAI Pro buy grid")
      : trade.Sell(lots, _Symbol, 0, 0, 0, "NexusGridAI Pro sell grid");
   if(!ok) Print("NexusGridAI open failed retcode=", trade.ResultRetcode(), " ", trade.ResultRetcodeDescription());
}
//+------------------------------------------------------------------+
