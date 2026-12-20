//+------------------------------------------------------------------+
//| NexusBridge.mq5                                                  |
//| Expert Advisor: pulls owner-approved orders from NEXUS PAY AI    |
//| and executes them in this MetaTrader 5 terminal.                 |
//|                                                                  |
//| UNTESTED IN A LIVE TERMINAL. Run it on a DEMO account first and  |
//| read integrations/mt5/README.ar.md before attaching it.          |
//+------------------------------------------------------------------+
#property copyright "NEXUS PAY AI"
#property version   "1.00"
#property strict

#include <Trade\Trade.mqh>

input string ServerUrl         = "https://YOUR-SERVER";  // Origin only: no path, no trailing slash
input string SharedSecret      = "";                     // Same value as NEXUS_EXECUTION_EA_SECRET (ASCII)
input int    PollSeconds       = 10;                     // How often to ask for approved orders
input int    MaxSlippagePoints = 20;                     // Maximum deviation allowed when filling
input long   MagicNumber       = 20260101;               // Marks trades opened by this EA
input double MaxLotsGuard      = 0.05;                   // Local volume cap, independent of the server
input bool   AllowLiveAccount  = false;                  // Must be true to run on a real-money account
input string FeedSymbols       = "EURUSD,GBPUSD,USDJPY"; // Symbols whose closed candles are sent to the server
input string FeedTimeframes    = "1h";                   // Any of 1m,5m,15m,1h,4h,1d,1w (comma separated)
input int    FeedBars          = 250;                    // Closed bars per push, 50 to 250

CTrade trade;
const string EmptySha256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

//--- crypto helpers ---------------------------------------------------------
string Hex(const uchar &bytes[])
  {
   string text = "";
   for(int i = 0; i < ArraySize(bytes); i++)
      text += StringFormat("%02x", bytes[i]);
   return text;
  }

void Utf8(const string text, uchar &out[])
  {
   int written = StringToCharArray(text, out, 0, WHOLE_ARRAY, CP_UTF8);
   ArrayResize(out, MathMax(written - 1, 0)); // drop the terminating zero
  }

bool Sha256(const uchar &data[], uchar &out[])
  {
   uchar unusedKey[];
   return CryptEncode(CRYPT_HASH_SHA256, data, unusedKey, out) > 0;
  }

string Sha256Hex(const string text)
  {
   uchar data[], digest[];
   Utf8(text, data);
   if(ArraySize(data) == 0)
      return EmptySha256; // CryptEncode rejects an empty buffer
   return Sha256(data, digest) ? Hex(digest) : "";
  }

string HmacSha256Hex(const string key, const string message)
  {
   uchar keyBytes[], block[], ipad[], opad[], msg[], digest[];
   Utf8(key, keyBytes);
   ArrayResize(block, 64);
   ArrayInitialize(block, 0);
   if(ArraySize(keyBytes) > 64)
     {
      if(!Sha256(keyBytes, digest))
         return "";
      ArrayCopy(block, digest, 0, 0, WHOLE_ARRAY);
     }
   else
      ArrayCopy(block, keyBytes, 0, 0, WHOLE_ARRAY);

   ArrayResize(ipad, 64);
   ArrayResize(opad, 64);
   for(int i = 0; i < 64; i++)
     {
      ipad[i] = (uchar)(block[i] ^ 0x36);
      opad[i] = (uchar)(block[i] ^ 0x5c);
     }
   Utf8(message, msg);
   uchar inner[], innerDigest[], outer[], outerDigest[];
   ArrayResize(inner, 64 + ArraySize(msg));
   ArrayCopy(inner, ipad, 0, 0, 64);
   if(ArraySize(msg) > 0)
      ArrayCopy(inner, msg, 64, 0, WHOLE_ARRAY);
   if(!Sha256(inner, innerDigest))
      return "";
   ArrayResize(outer, 64 + 32);
   ArrayCopy(outer, opad, 0, 0, 64);
   ArrayCopy(outer, innerDigest, 64, 0, WHOLE_ARRAY);
   return Sha256(outer, outerDigest) ? Hex(outerDigest) : "";
  }

// Values computed with Node's crypto module; see integrations/mt5/README.ar.md.
bool SelfTestSignature()
  {
   const string message = "1767268800\n0123456789abcdef\nPOST\n/api/execution/ea/report\n" +
                          Sha256Hex("id=abc\noutcome=filled\n");
   bool shortKey = HmacSha256Hex("nexus-selftest-key-0123456789-abcdefghij", message) ==
                   "fc9acdf78e7986594ce355e671403eb33f8d499de641c7f75bfc025e1f610c48";
   string hundredBytes = "";
   for(int i = 0; i < 100; i++)
      hundredBytes += "k"; // longer than the 64-byte block, so the key is hashed first
   bool longKey  = HmacSha256Hex(hundredBytes, message) ==
                   "2e2b0113e973e35f119c8c76fac4ee85dfe6b5226aff8062326042cfe6ee23aa";
   bool empty    = Sha256Hex("") == EmptySha256;
   bool bodyHash = Sha256Hex("id=abc\noutcome=filled\n") == "98b26110a75c52b56e4a81de7af10315fc92159effc694840d8954a3c13be1f9";
   PrintFormat("NexusBridge self-test: short key %s, long key %s, empty hash %s, body hash %s",
               shortKey ? "PASS" : "FAIL", longKey ? "PASS" : "FAIL", empty ? "PASS" : "FAIL", bodyHash ? "PASS" : "FAIL");
   return shortKey && longKey && empty && bodyHash;
  }

//--- server calls -----------------------------------------------------------
string Nonce()
  {
   const string digits = "0123456789abcdef";
   string nonce = "";
   for(int i = 0; i < 24; i++)
      nonce += StringSubstr(digits, MathRand() % 16, 1);
   return nonce;
  }

string AccountMode()
  {
   return (ENUM_ACCOUNT_TRADE_MODE)AccountInfoInteger(ACCOUNT_TRADE_MODE) == ACCOUNT_TRADE_MODE_REAL ? "live" : "demo";
  }

// Returns the HTTP status, or -1 when the request could not be sent.
int Call(const string method, const string route, const string body, string &response)
  {
   const string path = "/api/execution/ea" + route;
   const string timestamp = IntegerToString((long)TimeGMT());
   const string nonce = Nonce();
   const string message = timestamp + "\n" + nonce + "\n" + method + "\n" + path + "\n" + Sha256Hex(body);
   const string signature = HmacSha256Hex(SharedSecret, message);
   if(signature == "")
     {
      response = "signature failed";
      return -1;
     }
   const string headers = "X-Nexus-Timestamp: " + timestamp + "\r\n" +
                          "X-Nexus-Nonce: " + nonce + "\r\n" +
                          "X-Nexus-Signature: " + signature + "\r\n" +
                          "X-Nexus-Account-Mode: " + AccountMode() + "\r\n" +
                          "Content-Type: text/plain\r\n";
   uchar data[], result[];
   string resultHeaders;
   Utf8(body, data);
   ResetLastError();
   const int status = WebRequest(method, ServerUrl + path, headers, 10000, data, result, resultHeaders);
   if(status == -1)
     {
      response = "WebRequest error " + IntegerToString(GetLastError()) + " (is the URL allowed in Tools > Options > Expert Advisors?)";
      return -1;
     }
   response = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
   return status;
  }

string OneLine(string text)
  {
   StringReplace(text, "\r", " ");
   StringReplace(text, "\n", " ");
   return StringSubstr(text, 0, 180);
  }

bool SendWithRetry(const string route, const string body)
  {
   for(int attempt = 0; attempt < 3; attempt++)
     {
      string response;
      const int status = Call("POST", route, body, response);
      if(status == 200)
         return true;
      PrintFormat("NexusBridge: %s failed (%d): %s", route, status, OneLine(response));
      if(status >= 400 && status < 500 && status != 429)
         return false; // the server refused it; retrying cannot help
      Sleep(1000);
     }
   return false;
  }

void ReportFill(const string id, const double price, const ulong ticket)
  {
   SendWithRetry("/report", "id=" + id + "\noutcome=filled\nprice=" + DoubleToString(price, 8) + "\nticket=" + IntegerToString((long)ticket) + "\n");
  }

void ReportFailure(const string id, const string reason)
  {
   PrintFormat("NexusBridge: order %s not executed: %s", id, reason);
   SendWithRetry("/report", "id=" + id + "\noutcome=failed\nerror=" + OneLine(reason) + "\n");
  }

//--- execution ---------------------------------------------------------------
void Execute(const string id, const string side, const string symbol, double volume, const double sl, const double tp)
  {
   // Local guards that do not depend on the server being right.
   if(side != "buy" && side != "sell")
     {
      ReportFailure(id, "unknown side");
      return;
     }
   if(sl <= 0.0)
     {
      ReportFailure(id, "missing stop loss");
      return;
     }
   if(!SymbolSelect(symbol, true))
     {
      ReportFailure(id, "symbol " + symbol + " is not available at this broker");
      return;
     }
   const double step = SymbolInfoDouble(symbol, SYMBOL_VOLUME_STEP);
   const double minimum = SymbolInfoDouble(symbol, SYMBOL_VOLUME_MIN);
   if(step > 0.0)
      volume = MathFloor(volume / step + 1e-9) * step;
   if(volume < minimum || volume > MaxLotsGuard)
     {
      ReportFailure(id, "volume outside the allowed range");
      return;
     }
   const double ask = SymbolInfoDouble(symbol, SYMBOL_ASK);
   const double bid = SymbolInfoDouble(symbol, SYMBOL_BID);
   const bool buy = side == "buy";
   if(ask <= 0.0 || bid <= 0.0 || (buy ? sl >= bid : sl <= ask) || (tp > 0.0 && (buy ? tp <= ask : tp >= bid)))
     {
      ReportFailure(id, "stop loss or take profit is on the wrong side of the current price");
      return;
     }

   trade.SetExpertMagicNumber(MagicNumber);
   trade.SetDeviationInPoints(MaxSlippagePoints);
   const string comment = "nx:" + id;
   const bool sent = buy ? trade.Buy(volume, symbol, 0.0, sl, tp, comment) : trade.Sell(volume, symbol, 0.0, sl, tp, comment);
   const uint code = trade.ResultRetcode();
   if(sent && (code == TRADE_RETCODE_DONE || code == TRADE_RETCODE_DONE_PARTIAL))
      ReportFill(id, trade.ResultPrice(), trade.ResultDeal());
   else
      ReportFailure(id, "retcode " + IntegerToString((long)code) + " " + trade.ResultRetcodeDescription());
  }

bool ParseOrder(const string text, string &id, string &side, string &symbol, double &volume, double &sl, double &tp)
  {
   string lines[];
   const int count = StringSplit(text, '\n', lines);
   if(count < 1)
      return false;
   StringTrimRight(lines[0]);
   if(lines[0] != "ORDER")
      return false;
   id = side = symbol = "";
   volume = sl = tp = 0.0;
   for(int i = 1; i < count; i++)
     {
      StringTrimRight(lines[i]);
      const int eq = StringFind(lines[i], "=");
      if(eq < 1)
         continue;
      const string key = StringSubstr(lines[i], 0, eq);
      const string value = StringSubstr(lines[i], eq + 1);
      if(key == "id")
         id = value;
      else if(key == "side")
         side = value;
      else if(key == "symbol")
         symbol = value;
      else if(key == "volume")
         volume = StringToDouble(value);
      else if(key == "sl")
         sl = StringToDouble(value);
      else if(key == "tp")
         tp = StringToDouble(value);
     }
   return id != "" && side != "" && symbol != "";
  }

void PollOnce()
  {
   string response;
   const int status = Call("GET", "/next", "", response);
   if(status != 200)
     {
      PrintFormat("NexusBridge: poll failed (%d): %s", status, OneLine(response));
      return;
     }
   string id, side, symbol;
   double volume, sl, tp;
   if(StringFind(response, "NONE") == 0 || !ParseOrder(response, id, side, symbol, volume, sl, tp))
      return;
   PrintFormat("NexusBridge: executing order %s (%s %s %.2f)", id, side, symbol, volume);
   Execute(id, side, symbol, volume, sl, tp);
  }

//--- closed-trade results (feeds the server's daily loss limit) -------------------
string OrderIdOfPosition(const ulong positionId)
  {
   if(!HistorySelectByPosition(positionId))
      return "";
   for(int i = 0; i < HistoryDealsTotal(); i++)
     {
      const ulong ticket = HistoryDealGetTicket(i);
      if((ENUM_DEAL_ENTRY)HistoryDealGetInteger(ticket, DEAL_ENTRY) != DEAL_ENTRY_IN)
         continue;
      const string comment = HistoryDealGetString(ticket, DEAL_COMMENT);
      if(StringFind(comment, "nx:") == 0)
         return StringSubstr(comment, 3);
     }
   return "";
  }

void ReportClosedPositions()
  {
   const datetime to = TimeCurrent();
   if(!HistorySelect(to - 7 * 86400, to))
      return;
   ulong positions[];
   for(int i = 0; i < HistoryDealsTotal(); i++)
     {
      const ulong ticket = HistoryDealGetTicket(i);
      if(HistoryDealGetInteger(ticket, DEAL_MAGIC) != MagicNumber ||
         (ENUM_DEAL_ENTRY)HistoryDealGetInteger(ticket, DEAL_ENTRY) != DEAL_ENTRY_OUT)
         continue;
      const ulong positionId = (ulong)HistoryDealGetInteger(ticket, DEAL_POSITION_ID);
      if(GlobalVariableCheck("nx_rep_" + IntegerToString((long)positionId)) || PositionSelectByTicket(positionId))
         continue; // already reported, or still open
      bool known = false;
      for(int k = 0; k < ArraySize(positions); k++)
         known = known || positions[k] == positionId;
      if(!known)
        {
         ArrayResize(positions, ArraySize(positions) + 1);
         positions[ArraySize(positions) - 1] = positionId;
        }
     }
   for(int k = 0; k < ArraySize(positions); k++)
     {
      const string id = OrderIdOfPosition(positions[k]);
      if(id == "")
         continue;
      double profit = 0.0; // HistorySelectByPosition above selected exactly this position's deals
      for(int i = 0; i < HistoryDealsTotal(); i++)
        {
         const ulong ticket = HistoryDealGetTicket(i);
         profit += HistoryDealGetDouble(ticket, DEAL_PROFIT) + HistoryDealGetDouble(ticket, DEAL_SWAP) +
                   HistoryDealGetDouble(ticket, DEAL_COMMISSION) + HistoryDealGetDouble(ticket, DEAL_FEE);
        }
      if(SendWithRetry("/closed", "id=" + id + "\nprofit=" + DoubleToString(profit, 2) + "\n"))
         GlobalVariableSet("nx_rep_" + IntegerToString((long)positions[k]), 1.0);
     }
  }

//--- live candles for the trading desk --------------------------------------------
string          g_feedSymbol[];
string          g_feedFrame[];
ENUM_TIMEFRAMES g_feedPeriod[];
datetime        g_feedLast[]; // open time of the newest bar already sent, per series

bool PeriodOf(const string name, ENUM_TIMEFRAMES &period)
  {
   if(name == "1m")  { period = PERIOD_M1;  return true; }
   if(name == "5m")  { period = PERIOD_M5;  return true; }
   if(name == "15m") { period = PERIOD_M15; return true; }
   if(name == "1h")  { period = PERIOD_H1;  return true; }
   if(name == "4h")  { period = PERIOD_H4;  return true; }
   if(name == "1d")  { period = PERIOD_D1;  return true; }
   if(name == "1w")  { period = PERIOD_W1;  return true; }
   return false;
  }

void SplitList(const string text, string &items[])
  {
   string parts[];
   const int count = StringSplit(text, ',', parts);
   ArrayResize(items, 0);
   for(int i = 0; i < count; i++)
     {
      StringTrimLeft(parts[i]);
      StringTrimRight(parts[i]);
      if(parts[i] == "")
         continue;
      ArrayResize(items, ArraySize(items) + 1);
      items[ArraySize(items) - 1] = parts[i];
     }
  }

void SetUpFeed()
  {
   string symbols[], frames[];
   SplitList(FeedSymbols, symbols);
   SplitList(FeedTimeframes, frames);
   for(int s = 0; s < ArraySize(symbols); s++)
      for(int f = 0; f < ArraySize(frames); f++)
        {
         ENUM_TIMEFRAMES period;
         if(!PeriodOf(frames[f], period) || ArraySize(g_feedSymbol) >= 60)
           {
            PrintFormat("NexusBridge: feed series %s %s skipped", symbols[s], frames[f]);
            continue;
           }
         const int n = ArraySize(g_feedSymbol) + 1;
         ArrayResize(g_feedSymbol, n);
         ArrayResize(g_feedFrame, n);
         ArrayResize(g_feedPeriod, n);
         ArrayResize(g_feedLast, n);
         g_feedSymbol[n - 1] = symbols[s];
         StringToUpper(g_feedSymbol[n - 1]);
         g_feedFrame[n - 1] = frames[f];
         g_feedPeriod[n - 1] = period;
         g_feedLast[n - 1] = 0;
        }
   PrintFormat("NexusBridge: sending closed candles for %d series.", ArraySize(g_feedSymbol));
  }

// MT5 bar times are in the broker's server time. The server wants UTC, so subtract the offset.
// Real offsets are whole multiples of 15 minutes, which absorbs the small error of the estimate.
long ServerToUtcOffsetSeconds()
  {
   const long raw = (long)TimeTradeServer() - (long)TimeGMT();
   return (long)MathRound((double)raw / 900.0) * 900;
  }

void PushSeries(const int index)
  {
   const string symbol = g_feedSymbol[index];
   if(!SymbolSelect(symbol, true))
      return;
   MqlRates rates[];
   ArraySetAsSeries(rates, false); // oldest first
   const int bars = (int)MathMax(50, MathMin(250, FeedBars));
   const int copied = CopyRates(symbol, g_feedPeriod[index], 1, bars, rates); // start 1 skips the forming bar
   if(copied < 1 || rates[copied - 1].time == g_feedLast[index])
      return;
   const long offset = ServerToUtcOffsetSeconds();
   const int digits = (int)SymbolInfoInteger(symbol, SYMBOL_DIGITS);
   string body = "symbol=" + symbol + "\ntimeframe=" + g_feedFrame[index] + "\n";
   for(int i = 0; i < copied; i++)
      body += StringFormat("%I64d,%s,%s,%s,%s,%I64d\n", (long)rates[i].time - offset,
                           DoubleToString(rates[i].open, digits), DoubleToString(rates[i].high, digits),
                           DoubleToString(rates[i].low, digits), DoubleToString(rates[i].close, digits), rates[i].tick_volume);
   string response;
   const int status = Call("POST", "/candles", body, response);
   if(status == 200)
      g_feedLast[index] = rates[copied - 1].time;
   else
      PrintFormat("NexusBridge: candle push for %s %s failed (%d): %s", symbol, g_feedFrame[index], status, OneLine(response));
  }

void PushFeed()
  {
   for(int i = 0; i < ArraySize(g_feedSymbol); i++)
      PushSeries(i);
  }

//--- lifecycle ---------------------------------------------------------------
int OnInit()
  {
   if(!SelfTestSignature())
     {
      Print("NexusBridge: signature self-test FAILED; refusing to start. Do not use this build.");
      return INIT_FAILED;
     }
   if(StringLen(SharedSecret) < 32)
     {
      Print("NexusBridge: SharedSecret must be at least 32 ASCII characters.");
      return INIT_PARAMETERS_INCORRECT;
     }
   if(StringFind(ServerUrl, "https://") != 0 || StringSubstr(ServerUrl, StringLen(ServerUrl) - 1) == "/")
     {
      Print("NexusBridge: ServerUrl must start with https:// and have no trailing slash.");
      return INIT_PARAMETERS_INCORRECT;
     }
   if(AccountMode() == "live" && !AllowLiveAccount)
     {
      Print("NexusBridge: this is a REAL-money account and AllowLiveAccount is false. Refusing to start.");
      return INIT_FAILED;
     }
   if(PollSeconds < 5 || MaxLotsGuard <= 0.0)
      return INIT_PARAMETERS_INCORRECT;
   MathSrand((int)(TimeLocal() ^ GetTickCount()));
   SetUpFeed();
   EventSetTimer(PollSeconds);
   PrintFormat("NexusBridge started on a %s account. Allow %s under Tools > Options > Expert Advisors > Allow WebRequest.",
               AccountMode(), ServerUrl);
   return INIT_SUCCEEDED;
  }

void OnDeinit(const int reason)
  {
   EventKillTimer();
  }

void OnTimer()
  {
   ReportClosedPositions();
   PollOnce();
   PushFeed();
  }
