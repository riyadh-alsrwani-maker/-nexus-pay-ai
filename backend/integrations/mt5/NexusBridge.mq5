//+------------------------------------------------------------------+
//| NexusBridge.mq5 - approval-only bridge between NEXUS PAY AI and   |
//| a MetaTrader 5 account (e.g. Tickmill).                           |
//|                                                                    |
//| It only executes tickets the owner approved in the NEXUS portal.  |
//| Lots are sized here from this account's equity and the symbol's   |
//| contract specification. Every order carries a stop loss.          |
//| Your MT5 login and password never leave this terminal.            |
//|                                                                    |
//| Setup: Tools > Options > Expert Advisors > "Allow WebRequest for  |
//| listed URL" and add your NEXUS domain. Attach to an XAUUSD chart. |
//+------------------------------------------------------------------+
#property copyright "NEXUS PAY AI"
#property version   "1.00"
#property description "NEXUS Gold Bridge: executes NEXUS PAY AI gold tickets only after owner approval (APPROVE). Every trade has a stop loss and take profit, with caps on risk, lots, spread and daily loss."
#property strict

#include <Trade/Trade.mqh>

input string InpBridgeUrl         = "https://nexus-pay-ai-production.up.railway.app/api/bridge/mt5"; // NEXUS bridge URL
input string InpBridgeToken       = "";        // Same value as NEXUS_MT5_BRIDGE_TOKEN (32+ characters)
input string InpSymbol            = "XAUUSD";  // Broker symbol for gold
input double InpMaxRiskPercent    = 0.5;       // Hard cap: % of equity risked per trade
input double InpMaxLots           = 0.10;      // Hard cap: lots per trade
input double InpMaxDailyLossPct   = 2.0;       // Stop taking tickets after this daily loss (% of start equity)
input int    InpMaxSpreadPoints   = 80;        // Skip if the spread is wider than this
input int    InpPollSeconds       = 30;        // How often to ask NEXUS for approved tickets
input bool   InpBreakevenAt1R     = true;      // Move SL to entry after +1R
input long   InpMagic             = 7710001;   // Identifies NEXUS positions

CTrade   trade;
double   g_dayStartEquity = 0;
int      g_day = -1;
int      g_digits = 2;

int OnInit()
{
   if(StringLen(InpBridgeToken) < 32) { Print("NexusBridge: set InpBridgeToken (32+ characters)"); return INIT_PARAMETERS_INCORRECT; }
   if(!SymbolSelect(InpSymbol, true)) { Print("NexusBridge: unknown symbol ", InpSymbol); return INIT_PARAMETERS_INCORRECT; }
   g_digits = (int)SymbolInfoInteger(InpSymbol, SYMBOL_DIGITS);
   trade.SetExpertMagicNumber(InpMagic);
   trade.SetDeviationInPoints(30);
   EventSetTimer(MathMax(10, InpPollSeconds));
   ResetDay();
   Print("NexusBridge started on ", InpSymbol, ". Max risk ", InpMaxRiskPercent, "%, max lots ", InpMaxLots);
   return INIT_SUCCEEDED;
}

void OnDeinit(const int reason) { EventKillTimer(); }

void ResetDay()
{
   MqlDateTime t; TimeToStruct(TimeCurrent(), t);
   if(t.day_of_year != g_day) { g_day = t.day_of_year; g_dayStartEquity = AccountInfoDouble(ACCOUNT_EQUITY); }
}

bool DailyLossExceeded()
{
   ResetDay();
   double equity = AccountInfoDouble(ACCOUNT_EQUITY);
   return g_dayStartEquity > 0 && (g_dayStartEquity - equity) / g_dayStartEquity * 100.0 >= InpMaxDailyLossPct;
}

string Headers() { return "X-Nexus-Bridge-Token: " + InpBridgeToken + "\r\n"; }

bool HttpGet(const string url, string &body)
{
   char data[], result[]; string headers;
   int code = WebRequest("GET", url, Headers(), 10000, data, result, headers);
   if(code != 200) { if(code == -1) Print("NexusBridge: WebRequest failed (allow the URL in Options), error ", GetLastError()); return false; }
   body = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
   return true;
}

void Report(const string id, const string status, const ulong ticket, const double price, const double lots, const string message)
{
   string payload = "id=" + id + "&status=" + status + "&brokerTicket=" + (string)ticket +
                    "&fillPrice=" + DoubleToString(price, g_digits) + "&lots=" + DoubleToString(lots, 2) + "&message=" + message;
   char data[], result[]; string headers;
   StringToCharArray(payload, data, 0, StringLen(payload), CP_UTF8);
   WebRequest("POST", InpBridgeUrl + "/result", Headers() + "Content-Type: application/x-www-form-urlencoded\r\n", 10000, data, result, headers);
}

double SizeLots(const double stopDistance, const double riskFraction)
{
   double equity   = AccountInfoDouble(ACCOUNT_EQUITY);
   double riskPct  = MathMin(riskFraction * 100.0, InpMaxRiskPercent);
   double contract = SymbolInfoDouble(InpSymbol, SYMBOL_TRADE_CONTRACT_SIZE);
   double step     = SymbolInfoDouble(InpSymbol, SYMBOL_VOLUME_STEP);
   double minLot   = SymbolInfoDouble(InpSymbol, SYMBOL_VOLUME_MIN);
   if(contract <= 0 || step <= 0 || stopDistance <= 0) return 0;
   double lots = equity * riskPct / 100.0 / (stopDistance * contract);
   lots = MathMin(lots, InpMaxLots);
   lots = MathFloor(lots / step) * step;
   if(lots < minLot) return 0;           // even the minimum lot would exceed the risk cap
   return NormalizeDouble(lots, 2);
}

void Execute(const string line)
{
   string f[];
   if(StringSplit(line, '|', f) < 5) return;
   string id = f[0], side = f[1];
   double stopDist = StringToDouble(f[2]), targetDist = StringToDouble(f[3]), risk = StringToDouble(f[4]);

   if(DailyLossExceeded())                         { Report(id, "failed", 0, 0, 0, "daily loss limit reached"); return; }
   if(PositionSelect(InpSymbol))                   { Report(id, "failed", 0, 0, 0, "position already open"); return; }
   long spread = SymbolInfoInteger(InpSymbol, SYMBOL_SPREAD);
   if(spread > InpMaxSpreadPoints)                 { Report(id, "failed", 0, 0, 0, "spread too wide"); return; }
   double lots = SizeLots(stopDist, risk);
   if(lots <= 0)                                   { Report(id, "failed", 0, 0, 0, "lot size below broker minimum for the risk cap"); return; }

   double ask = SymbolInfoDouble(InpSymbol, SYMBOL_ASK), bid = SymbolInfoDouble(InpSymbol, SYMBOL_BID);
   bool ok;
   string comment = "NX|" + StringSubstr(id, 0, 8) + "|" + DoubleToString(stopDist, 2);
   if(side == "buy")
      ok = trade.Buy(lots, InpSymbol, ask, NormalizeDouble(ask - stopDist, g_digits), NormalizeDouble(ask + targetDist, g_digits), comment);
   else if(side == "sell")
      ok = trade.Sell(lots, InpSymbol, bid, NormalizeDouble(bid + stopDist, g_digits), NormalizeDouble(bid - targetDist, g_digits), comment);
   else { Report(id, "failed", 0, 0, 0, "unknown side"); return; }

   if(ok && trade.ResultRetcode() == TRADE_RETCODE_DONE)
      Report(id, "filled", trade.ResultOrder(), trade.ResultPrice(), lots, "ok");
   else
      Report(id, "failed", 0, 0, 0, "retcode " + (string)trade.ResultRetcode());
}

// Breakeven after +1R for NEXUS positions (the original stop distance is stored in the comment).
void ManagePositions()
{
   if(!InpBreakevenAt1R) return;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      ulong ticket = PositionGetTicket(i);
      if(!PositionSelectByTicket(ticket) || PositionGetInteger(POSITION_MAGIC) != InpMagic) continue;
      string parts[];
      if(StringSplit(PositionGetString(POSITION_COMMENT), '|', parts) < 3) continue;
      double r = StringToDouble(parts[2]);
      double open = PositionGetDouble(POSITION_PRICE_OPEN), sl = PositionGetDouble(POSITION_SL), tp = PositionGetDouble(POSITION_TP);
      bool isBuy = PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY;
      double price = isBuy ? SymbolInfoDouble(InpSymbol, SYMBOL_BID) : SymbolInfoDouble(InpSymbol, SYMBOL_ASK);
      if(r <= 0) continue;
      if(isBuy && price - open >= r && sl < open)  trade.PositionModify(ticket, NormalizeDouble(open, g_digits), tp);
      if(!isBuy && open - price >= r && (sl > open || sl == 0)) trade.PositionModify(ticket, NormalizeDouble(open, g_digits), tp);
   }
}

void OnTimer()
{
   ManagePositions();
   string body;
   if(!HttpGet(InpBridgeUrl + "/next", body) || StringLen(body) == 0) return;
   string lines[];
   int n = StringSplit(body, '\n', lines);
   for(int i = 0; i < n; i++) if(StringLen(lines[i]) > 10) Execute(lines[i]);
}
