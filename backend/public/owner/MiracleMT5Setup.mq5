#property description "MIRACLE execution bridge for BTCUSDT on the configured MT5 account"
#property copyright "NEXUS PAY AI"
#property version   "1.01"
#property strict

#include <Trade\Trade.mqh>

input string ServerUrl         = "https://nexus-pay-ai-production.up.railway.app";  // Origin only: no path, no trailing slash
input string SharedSecret      = "";                     // Same value as NEXUS_EXECUTION_EA_SECRET (ASCII)
input int    PollSeconds       = 30;                     // How often to ask for approved orders
input int    MaxSlippagePoints = 20;                     // Maximum deviation allowed when filling
input long   MagicNumber       = 20260101;               // Marks trades opened by this EA
input double MaxLotsGuard      = 0.01;                   // Local volume cap, independent of the server
input bool AllowRealAccount = false;
input long ExecutionLogin = 0;
input string ExecutionServer = "GTCGlobalTrade-Server";
input double MaxSpreadPrice = 0.0; // Difference between ask and bid in price units
input double MaxLossAtStop = 0.0;  // Estimated loss at stop in account currency

bool ExecutionAccountMatches()
  {
   const long mode = AccountInfoInteger(ACCOUNT_TRADE_MODE);
   return (mode == ACCOUNT_TRADE_MODE_DEMO || (AllowRealAccount && mode == ACCOUNT_TRADE_MODE_REAL)) &&
          AccountInfoInteger(ACCOUNT_LOGIN) == ExecutionLogin &&
          AccountInfoString(ACCOUNT_SERVER) == ExecutionServer && _Symbol == "BTCUSDT";
  }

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
   if(!ExecutionAccountMatches())
      return -1;
   const string identity = "[\"" + AccountMode() + "\",\"" + IntegerToString(ExecutionLogin) +
                           "\",\"" + ExecutionServer + "\"]\n";
   const string payload = identity + body;
   const string path = "/api/execution/ea" + route;
   const string timestamp = IntegerToString((long)TimeGMT());
   const string nonce = Nonce();
   const string message = timestamp + "\n" + nonce + "\n" + method + "\n" + path + "\n" + Sha256Hex(payload);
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
   char data[], result[];
   string resultHeaders;
   const int length = StringToCharArray(payload, data, 0, WHOLE_ARRAY, CP_UTF8);
   if(length < 1)
      return -1;
   ArrayResize(data, length - 1);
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
   if(!ExecutionAccountMatches() || symbol != _Symbol || StringLen(id) != 12 ||
      PositionSelect(symbol) || OrdersTotal() > 0)
     {
      ReportFailure(id, "account, symbol, or open exposure check failed");
      return;
     }
   const double step = SymbolInfoDouble(symbol, SYMBOL_VOLUME_STEP);
   const double minimum = SymbolInfoDouble(symbol, SYMBOL_VOLUME_MIN);
   const double maximum = MathMin(MaxLotsGuard, SymbolInfoDouble(symbol, SYMBOL_VOLUME_MAX));
   if(!MathIsValidNumber(volume) || step <= 0.0 || volume < minimum || volume > maximum ||
      MathAbs(volume / step - MathRound(volume / step)) > 1e-7)
     {
      ReportFailure(id, "volume outside the broker lot grid or configured cap");
      return;
     }
   MqlTick tick;
   if(!SymbolInfoTick(symbol, tick) || TimeTradeServer() - tick.time > 30 ||
      tick.ask < tick.bid || tick.ask - tick.bid > MaxSpreadPrice)
     {
      ReportFailure(id, "stale quote or spread beyond the configured limit");
      return;
     }
   const double ask = tick.ask;
   const double bid = tick.bid;
   const bool buy = side == "buy";
   if(ask <= 0.0 || bid <= 0.0 || (buy ? sl >= bid : sl <= ask) || (tp > 0.0 && (buy ? tp <= ask : tp >= bid)))
     {
      ReportFailure(id, "stop loss or take profit is on the wrong side of the current price");
      return;
     }

   double estimatedProfit;
   if(!OrderCalcProfit(buy ? ORDER_TYPE_BUY : ORDER_TYPE_SELL, symbol, volume,
      buy ? ask : bid, sl, estimatedProfit) || estimatedProfit >= 0.0 ||
      -estimatedProfit > MaxLossAtStop || !trade.SetTypeFillingBySymbol(symbol) ||
      !ExecutionAccountMatches())
     {
      ReportFailure(id, "estimated stop loss or broker execution check failed");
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
      PrintFormat("Verify broker history before any further order. Order %s, MT5 retcode %u.", id, code);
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

// Positive matching only. A missing or ambiguous history result keeps the queue blocked.
void ReconcileFill(const string id)
  {
   if(StringLen(id) != 12 || !ExecutionAccountMatches())
      return;
   const datetime until = TimeCurrent();
   if(!HistorySelect(until - 7 * 86400, until))
      return;
   ulong match = 0, position = 0;
   double fill = 0.0;
   for(int i = 0; i < HistoryDealsTotal(); i++)
     {
      const ulong deal = HistoryDealGetTicket(i);
      if(HistoryDealGetString(deal, DEAL_SYMBOL) != _Symbol ||
         HistoryDealGetInteger(deal, DEAL_MAGIC) != MagicNumber ||
         HistoryDealGetInteger(deal, DEAL_ENTRY) != DEAL_ENTRY_IN ||
         HistoryDealGetString(deal, DEAL_COMMENT) != "nx:" + id)
         continue;
      const ulong identifier = (ulong)HistoryDealGetInteger(deal, DEAL_POSITION_ID);
      if(identifier == 0 || (position != 0 && position != identifier))
         return;
      position = identifier;
      match = deal;
      fill = HistoryDealGetDouble(deal, DEAL_PRICE);
     }
   if(match > 0 && fill > 0.0)
      ReportFill(id, fill, match);
  }

void PollOnce()
  {
   string response;
   const int status = Call("POST", "/next", "", response);
   if(status != 200)
     {
      PrintFormat("NexusBridge: poll failed (%d): %s", status, OneLine(response));
      return;
     }
   if(StringFind(response, "RECONCILE ") == 0)
     {
      ReconcileFill(StringSubstr(response, 10, 12));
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

bool PositionStillOpen(const ulong identifier)
  {
   for(int i = 0; i < PositionsTotal(); i++)
     {
      if(PositionGetTicket(i) > 0 && (ulong)PositionGetInteger(POSITION_IDENTIFIER) == identifier)
         return true;
     }
   return false;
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
      if(GlobalVariableCheck("nx_rep_" + IntegerToString((long)positionId)) || PositionStillOpen(positionId))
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

//--- lifecycle ---------------------------------------------------------------
bool setupReady = false;

int OnInit()
  {
   setupReady = false;
   EventKillTimer();
   string issues = "";
   if(!SelfTestSignature()) issues += "\nSignature self-test failed";
   if(ServerUrl != "https://nexus-pay-ai-production.up.railway.app") issues += "\nServerUrl: incorrect Railway URL";
   if(StringLen(SharedSecret) != 64) issues += "\nSharedSecret: 64 hex characters required";
   else
     {
      for(int i=0; i<64; i++)
         if(StringFind("0123456789abcdefABCDEF", StringSubstr(SharedSecret,i,1)) < 0)
           {
            issues += "\nSharedSecret: invalid format";
            break;
           }
     }
   if(_Symbol != "BTCUSDT") issues += "\nSymbol: BTCUSDT required";
   if(ExecutionLogin <= 0 || ExecutionLogin != AccountInfoInteger(ACCOUNT_LOGIN)) issues += "\nExecutionLogin: missing or different account";
   if(ExecutionServer == "" || ExecutionServer != AccountInfoString(ACCOUNT_SERVER) ||
      StringFind(ExecutionServer, "\"") >= 0 || StringFind(ExecutionServer, "\\") >= 0 ||
      StringFind(ExecutionServer, "\n") >= 0) issues += "\nExecutionServer: invalid or different server";
   if(AccountInfoInteger(ACCOUNT_TRADE_MODE) == ACCOUNT_TRADE_MODE_REAL && !AllowRealAccount)
      issues += "\nLive account locked (AllowRealAccount=false)";
   if(!ExecutionAccountMatches()) issues += "\nAccount or chart not authorized";
   if(PollSeconds < 10) issues += "\nPollSeconds: minimum 10";
   if(MaxSlippagePoints < 0) issues += "\nMaxSlippagePoints: negative";
   if(MaxLotsGuard <= 0 || MaxLotsGuard > 0.01) issues += "\nMaxLotsGuard: must be positive and at most 0.01";
   if(MaxSpreadPrice <= 0) issues += "\nMaxSpreadPrice: missing spread limit";
   if(MaxLossAtStop <= 0) issues += "\nMaxLossAtStop: missing loss limit";
   if(issues != "")
     {
      string message = "MIRACLE 1.01 | SETUP ONLY | NO ORDERS | F7: Inputs" + issues;
      Comment(message);
      Print(message);
      return INIT_SUCCEEDED;
     }
   Comment("MIRACLE 1.01 | Local settings valid. Server connection unverified.");
   MathSrand((int)(TimeLocal() ^ GetTickCount()));
   if(!EventSetTimer(PollSeconds))
      return INIT_FAILED;
   setupReady = true;
   PrintFormat("NexusBridge started on a %s account. Allow %s under Tools > Options > Expert Advisors > Allow WebRequest.",
               AccountMode(), ServerUrl);
   return INIT_SUCCEEDED;
  }

void OnDeinit(const int reason)
  {
   setupReady = false;
   Comment("");
   EventKillTimer();
  }

void OnTimer()
  {
   if(!setupReady) return;
   if(!ExecutionAccountMatches() || !TerminalInfoInteger(TERMINAL_CONNECTED))
      return;
   ReportClosedPositions();
   if(TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) &&
      MQLInfoInteger(MQL_TRADE_ALLOWED) && AccountInfoInteger(ACCOUNT_TRADE_EXPERT))
      PollOnce();
  }
