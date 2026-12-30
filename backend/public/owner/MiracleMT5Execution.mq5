#property description "MIRACLE execution bridge for gold and bitcoin. Attach to ONE chart only. Each market has its own button."
#property copyright "NEXUS PAY AI"
#property version   "1.17"
#property strict

#include <Trade\Trade.mqh>

enum DAILY_LOSS { 
   LOSS_5 = 5,   // 5%
   LOSS_10 = 10, // 10%
   LOSS_15 = 15, // 15%
   LOSS_20 = 20, // 20%
   LOSS_30 = 30, // 30%
   LOSS_50 = 50  // 50%
  };
enum DAILY_PROFIT {
   PROFIT_3000 = 3000,   // 3,000%
   PROFIT_10000 = 10000, // 10,000%
   PROFIT_50000 = 50000  // 50,000%
  };
input string SharedSecret      = "";                     // >>> الصق المفتاح السري هنا مرة واحدة (64 خانة)، والبوت يحفظه لهذا الحساب <<<
input bool   GoldOnVps         = true;                   // تشغيل الذهب على استضافة MetaTrader (على الكمبيوتر يُستخدم الزر)
input bool   BitcoinOnVps      = false;                  // تشغيل البيتكوين على استضافة MetaTrader (على الكمبيوتر يُستخدم الزر)
input string ServerUrl         = "https://nexus-pay-ai-production.up.railway.app";  // Origin only: no path, no trailing slash
input int    PollSeconds       = 10;                     // How often to send prices and ask for orders
input int    MaxSlippagePoints = 20;                     // Maximum deviation allowed when filling
input long   MagicNumber       = 20260101;               // Marks trades opened by this EA
input int    Contracts         = 100;                    // عدد العقود من 1 إلى 100، وكل عقد 0.01 لوت (أعلى حجم يقبله البوت هنا)
input bool AllowRealAccount = false;
input int    MaxGoldTrades     = 10;                     // أعلى عدد لصفقات الذهب المفتوحة معًا على الحساب التجريبي، والحقيقي صفقة واحدة دائمًا
input long ExecutionLogin = 0; // رقم الحساب: اتركه 0 ليأخذه البوت من الحساب المفتوح في MT5
input string AllowedServers = "Tickmill-Live,Tickmill-Demo,Exness-MT5Trial*,Exness-MT5Real*"; // Broker server names, comma separated. A * stands for the number some brokers add
input string BitcoinSymbols = "BTCUSDT,BTCUSD"; // The first one this broker has is used
input string GoldSymbols = "XAUUSD";            // Used when the chart itself is not gold. The chart's own XAUUSD symbol comes first, with any ending
input double MaxSpreadPrice = 50.0; // Bitcoin: largest ask minus bid, in price units
input double MaxSpreadGold = 1.0;  // Gold: largest ask minus bid, in price units
input double MaxLossAtStop = 200.0;  // Estimated loss at stop for each contract, in account currency
input double MinMarginLevel = 300.0; // Lowest margin level in percent that a new order may leave: equity divided by the margin of all open trades
input DAILY_LOSS MaxDailyLossPercent = LOSS_5; // Highest daily loss the AI agent may choose, share of the balance the day started with; reaching it pauses until the next day
input DAILY_PROFIT DailyProfitPercent = PROFIT_3000; // Closed profit per broker day that pauses new orders, share of the same balance
input bool TrailWithCandle = false; // Move the stop to the low (buy) or high (sell) of each closed candle, on this chart's timeframe. Use an M1 chart for momentum
input bool CloseGoldFriday = true; // Before the weekend: no new gold trades in the last 30 minutes, close the bot's gold trades in the last 10

const string GOLD = "XAUUSD";
string BitcoinSymbol = ""; // Filled by ResolveSymbols, empty until this broker's symbol is known
string GoldSymbol = "";

// The account and key in use, filled by LoadIdentity. The key is kept in this terminal's MQL5\Files folder, one file for
// each account, so putting the EA on a chart again does not ask for it. MT5 keeps the chart's inputs on this disk as well.
long botLogin = 0;
string botSecret = "";
bool keyIsNew = false; // pasted and not saved yet: it is saved when the server has accepted it for this account

string KeyFile()
  {
   return "miracle-key-" + IntegerToString(botLogin) + ".txt";
  }

string SavedKey()
  {
   if(!FileIsExist(KeyFile()))
      return "";
   const int file = FileOpen(KeyFile(), FILE_READ | FILE_TXT | FILE_ANSI);
   if(file == INVALID_HANDLE)
      return "";
   const string key = FileReadString(file);
   FileClose(file);
   return key;
  }

void SaveKey(const string key)
  {
   const int file = FileOpen(KeyFile(), FILE_WRITE | FILE_TXT | FILE_ANSI);
   if(file == INVALID_HANDLE || FileWriteString(file, key) == 0)
      Print("MIRACLE: the key was not saved. It will be needed again when the EA is attached again.");
   if(file != INVALID_HANDLE)
      FileClose(file);
  }

bool ValidKey(const string key)
  {
   for(int i = 0; i < StringLen(key); i++)
      if(StringFind("0123456789abcdefABCDEF", StringSubstr(key, i, 1)) < 0)
         return false;
   return StringLen(key) == 64;
  }

// A pasted key is used before the saved one. Without ExecutionLogin the EA uses the account that is open in MT5.
void LoadIdentity()
  {
   botLogin = ExecutionLogin > 0 ? ExecutionLogin : AccountInfoInteger(ACCOUNT_LOGIN);
   string pasted = SharedSecret;
   StringTrimLeft(pasted);
   StringTrimRight(pasted);
   botSecret = pasted == "" && botLogin > 0 ? SavedKey() : pasted;
   keyIsNew = botLogin > 0 && ValidKey(pasted) && SavedKey() != pasted;
  }
bool Traded(const string symbol)
  {
   return symbol != "" && (symbol == BitcoinSymbol || symbol == GoldSymbol);
  }

// "Name*" allows Name, and Name followed by one or two digits. Any other entry must be the whole name.
bool SameServer(const string allowed, const string server)
  {
   const int length = StringLen(allowed) - 1;
   if(length < 1 || StringGetCharacter(allowed, length) != '*')
      return allowed != "" && allowed == server;
   if(StringLen(server) - length > 2 || StringSubstr(server, 0, length) != StringSubstr(allowed, 0, length))
      return false;
   for(int i = length; i < StringLen(server); i++)
      if(StringGetCharacter(server, i) < '0' || StringGetCharacter(server, i) > '9')
         return false;
   return true;
  }

bool ServerAllowed()
  {
   string items[];
   const string server = AccountInfoString(ACCOUNT_SERVER);
   const int count = StringSplit(AllowedServers, ',', items);
   for(int i = 0; i < count; i++)
     {
      StringTrimLeft(items[i]);
      StringTrimRight(items[i]);
      if(SameServer(items[i], server))
         return true;
     }
   return false;
  }

bool AllowedAccount()
  {
   return botLogin > 0 && AccountInfoInteger(ACCOUNT_LOGIN) == botLogin &&
          ServerAllowed();
  }

string FirstAtBroker(const string list)
  {
   string items[];
   const int count = StringSplit(list, ',', items);
   for(int i = 0; i < count; i++)
     {
      StringTrimLeft(items[i]);
      StringTrimRight(items[i]);
      if(items[i] != "" && SymbolSelect(items[i], true))
         return items[i];
     }
   return "";
  }

// Repeated by the timer, because symbols can arrive after the EA has started.
void ResolveSymbols()
  {
   if(!TerminalInfoInteger(TERMINAL_CONNECTED) || !AllowedAccount())
      return;
   if(BitcoinSymbol == "")
      BitcoinSymbol = FirstAtBroker(BitcoinSymbols);
   if(GoldSymbol == "")
      GoldSymbol = StringFind(_Symbol, GOLD) == 0 ? _Symbol : FirstAtBroker(GoldSymbols);
  }

// The server knows gold by one name, whatever ending this broker adds to it.
string WireName(const string symbol)
  {
   return symbol == GoldSymbol ? GOLD : symbol;
  }

// The size and loss limits count on 100 ounces in a lot. Some account types use another size.
bool GoldContractFits()
  {
   return SymbolInfoDouble(GoldSymbol, SYMBOL_TRADE_CONTRACT_SIZE) == 100.0;
  }

double SpreadLimit(const string symbol)
  {
   return symbol == GoldSymbol ? MaxSpreadGold : MaxSpreadPrice;
  }

bool ExecutionAccountMatches()
  {
   const long mode = AccountInfoInteger(ACCOUNT_TRADE_MODE);
   return (mode == ACCOUNT_TRADE_MODE_DEMO || (AllowRealAccount && mode == ACCOUNT_TRADE_MODE_REAL)) &&
          AllowedAccount() && Traded(_Symbol);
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
   const string identity = "[\"" + AccountMode() + "\",\"" + IntegerToString(botLogin) +
                           "\",\"" + AccountInfoString(ACCOUNT_SERVER) + "\"]\n";
   const string payload = identity + body;
   const string path = "/api/execution/ea" + route;
   const string timestamp = IntegerToString((long)TimeGMT());
   const string nonce = Nonce();
   const string message = timestamp + "\n" + nonce + "\n" + method + "\n" + path + "\n" + Sha256Hex(payload);
   const string signature = HmacSha256Hex(botSecret, message);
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

//--- on/off buttons ----------------------------------------------------------
// One button for gold and one for bitcoin. Each choice is saved per account and
// magic number, so ON survives restarts until the user switches that market off
// or removes the EA. The first start of each is OFF.
// MetaTrader VPS has no screen and is not promised to copy saved choices, so there the
// GoldOnVps and BitcoinOnVps inputs decide. The owner page can still stop each market.
bool setupReady = false;

bool OnVps()
  {
   return TerminalInfoInteger(TERMINAL_VPS) != 0;
  }

// Shows the state on the chart. On the VPS nobody sees the chart, so each change goes to the log.
void Tell(const string status)
  {
   static string last = "";
   Comment(status);
   if(OnVps() && status != last)
      Print(status);
   last = status;
  }

string BotButton(const bool gold)
  {
   return gold ? "MIRACLE_BOT_GOLD" : "MIRACLE_BOT_BITCOIN";
  }

string BotSymbol(const bool gold)
  {
   return gold ? GoldSymbol : BitcoinSymbol;
  }

string BotKey(const bool gold)
  {
   return "nx_on_" + IntegerToString(botLogin) + "_" + IntegerToString(MagicNumber) + (gold ? "_gold" : "_btc");
  }

bool BotSaved(const bool gold)
  {
   if(OnVps())
      return gold ? GoldOnVps : BitcoinOnVps;
   return GlobalVariableCheck(BotKey(gold)) && GlobalVariableGet(BotKey(gold)) == 1.0;
  }

void SaveBot(const bool gold, const bool on)
  {
   if(OnVps())
      return;
   GlobalVariableSet(BotKey(gold), on ? 1.0 : 0.0);
   GlobalVariablesFlush();
  }

bool BotPressed(const bool gold)
  {
   if(OnVps())
      return BotSaved(gold);
   return ObjectFind(0, BotButton(gold)) >= 0 && ObjectGetInteger(0, BotButton(gold), OBJPROP_STATE) != 0;
  }

// Empty when this market can trade. A problem with one market does not stop the other.
string BotIssue(const bool gold)
  {
   const string symbol = BotSymbol(gold);
   return symbol == "" ? "الرمز غير متوفر" : gold && !GoldContractFits() ? "حجم عقد الذهب في هذا الحساب مختلف" : SpreadLimit(symbol) <= 0.0 ? "أدخل حد السبريد" : "";
  }

bool BotReady(const bool gold)
  {
   return setupReady && BotIssue(gold) == "";
  }

// Reading the button itself also catches a click made while a server call is running.
bool BotEnabled(const bool gold)
  {
   return BotReady(gold) && BotSaved(gold) && BotPressed(gold);
  }

string BotStatus()
  {
   return "MIRACLE 1.17 | Gold " + (BotEnabled(true) ? "ON" : "OFF") + " | Bitcoin " + (BotEnabled(false) ? "ON" : "OFF") + " | " +
          (dayStart > 0.0 ? "Highest daily loss " + IntegerToString((int)MaxDailyLossPercent) + "% = " + DoubleToString(DayLossLimit(), 2) + " | " : "");
  }

double dayStart = 0.0; // Balance at the start of the broker day, without the bot's results since then

double DayLossLimit()
  {
   return dayStart * (int)MaxDailyLossPercent / 100.0;
  }

//--- daily loss limit and profit target --------------------------------------
// Counts only this bot's positions, closed or open, including ones closed by hand.
// Reaching either one is saved, so a restart or a new amount cannot reopen the same day.
datetime BrokerDay()
  {
   const datetime now = TimeTradeServer();
   return now - now % 86400;
  }

string DailyKey()
  {
   return "nx_day_" + IntegerToString(botLogin) + "_" + IntegerToString(MagicNumber);
  }

enum DAY_PAUSE { DAY_OPEN, DAY_LOSS, DAY_PROFIT };

// Saved as the broker day for a loss pause, and the day plus 1 for a profit pause.
DAY_PAUSE DailyPause()
  {
   if(!GlobalVariableCheck(DailyKey()))
      return DAY_OPEN;
   const long saved = (long)GlobalVariableGet(DailyKey());
   const long day = (long)BrokerDay();
   return saved == day ? DAY_LOSS : saved == day + 1 ? DAY_PROFIT : DAY_OPEN;
  }

void SaveDailyPause(const DAY_PAUSE why)
  {
   GlobalVariableSet(DailyKey(), (double)((long)BrokerDay() + (why == DAY_PROFIT ? 1 : 0)));
   GlobalVariablesFlush();
  }

bool OpenedByBot(const ulong positionId)
  {
   if(!HistorySelectByPosition(positionId))
      return false;
   for(int i = 0; i < HistoryDealsTotal(); i++)
     {
      const ulong deal = HistoryDealGetTicket(i);
      if((ENUM_DEAL_ENTRY)HistoryDealGetInteger(deal, DEAL_ENTRY) == DEAL_ENTRY_IN &&
         HistoryDealGetInteger(deal, DEAL_MAGIC) == MagicNumber)
         return true;
     }
   return false;
  }

// Net result of the bot today. False means unknown, and callers must not trade.
// worst assumes every open position falls to its stop.
bool DayResult(double &total, double &closed, double &worst)
  {
   total = closed = worst = 0.0;
   const datetime day = BrokerDay();
   if(day <= 0 || !HistorySelect(day, day + 2 * 86400))
      return false;
   ulong ids[];
   double sums[];
   for(int i = 0; i < HistoryDealsTotal(); i++)
     {
      const ulong deal = HistoryDealGetTicket(i);
      if(deal == 0)
         return false;
      const ulong id = (ulong)HistoryDealGetInteger(deal, DEAL_POSITION_ID);
      if(id == 0 || !Traded(HistoryDealGetString(deal, DEAL_SYMBOL)))
         continue;
      int k = 0;
      while(k < ArraySize(ids) && ids[k] != id)
         k++;
      if(k == ArraySize(ids))
        {
         ArrayResize(ids, k + 1);
         ArrayResize(sums, k + 1);
         ids[k] = id;
         sums[k] = 0.0;
        }
      sums[k] += HistoryDealGetDouble(deal, DEAL_PROFIT) + HistoryDealGetDouble(deal, DEAL_SWAP) +
                 HistoryDealGetDouble(deal, DEAL_COMMISSION) + HistoryDealGetDouble(deal, DEAL_FEE);
     }
   for(int k = 0; k < ArraySize(ids); k++) // OpenedByBot changes the selected history, so it runs last
      if(OpenedByBot(ids[k]))
         closed += sums[k];
   total = worst = closed;
   for(int i = 0; i < PositionsTotal(); i++)
     {
      if(PositionGetTicket(i) == 0)
         return false;
      const string symbol = PositionGetString(POSITION_SYMBOL);
      if(!Traded(symbol) || PositionGetInteger(POSITION_MAGIC) != MagicNumber)
         continue;
      const double profit = PositionGetDouble(POSITION_PROFIT);
      const double swap = PositionGetDouble(POSITION_SWAP);
      const double stop = PositionGetDouble(POSITION_SL);
      double atStop;
      if(stop <= 0.0 || !OrderCalcProfit(PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY ? ORDER_TYPE_BUY : ORDER_TYPE_SELL,
         symbol, PositionGetDouble(POSITION_VOLUME), PositionGetDouble(POSITION_PRICE_OPEN), stop, atStop))
         atStop = -DBL_MAX / 4; // no stop means the loss is not bounded, so no second position
      total += profit + swap;
      worst += MathMin(profit, atStop) + swap;
     }
   return MathIsValidNumber(total);
  }

// Saves the pause when the limit or target is reached. False means no new orders now.
bool DailyLimitAllows(double &worst)
  {
   double total, closed;
   worst = 0.0;
   dayStart = 0.0;
   if(!DayResult(total, closed, worst))
      return false;
   dayStart = AccountInfoDouble(ACCOUNT_BALANCE) - closed;
   if(DailyPause() != DAY_OPEN || !MathIsValidNumber(dayStart) || dayStart <= 0.0)
      return false;
   const double profitTarget = dayStart * (int)DailyProfitPercent / 100.0;
   if(total <= -DayLossLimit())
     {
      SaveDailyPause(DAY_LOSS);
      PrintFormat("MIRACLE: daily loss limit reached (%.2f of %.2f). No new orders until the next broker day.", -total, DayLossLimit());
      return false;
     }
   if(closed >= profitTarget) // open profit can still disappear, so it does not count
     {
      SaveDailyPause(DAY_PROFIT);
      PrintFormat("MIRACLE: daily profit target reached (%.2f of %.2f). No new orders until the next broker day.", closed, profitTarget);
      return false;
     }
   return true;
  }

void PaintBotButton(const bool gold)
  {
   const bool on = BotSaved(gold);
   const bool ready = BotReady(gold);
   const DAY_PAUSE pause = ready && on ? DailyPause() : DAY_OPEN;
   const string name = gold ? "بوت الذهب" : "بوت البيتكوين";
   string label;
   color back;
   if(!ready)
     {
      label = on ? "بانتظار الإعدادات، اضغط للإيقاف" : setupReady ? BotIssue(gold) : "أكمل الإعدادات أولاً";
      back = on ? clrDarkOrange : clrDimGray;
     }
   else if(pause != DAY_OPEN)
     {
      label = pause == DAY_PROFIT ? "تحقق هدف الربح، يستأنف غدًا" : "بلغ حد الخسارة، يستأنف غدًا";
      back = pause == DAY_PROFIT ? clrRoyalBlue : clrDarkOrange;
     }
   else
     {
      label = on ? "يعمل، اضغط للإيقاف" : "متوقف، اضغط للتشغيل";
      back = on ? clrGreen : clrFireBrick;
     }
   ObjectSetString(0, BotButton(gold), OBJPROP_TEXT, name + ": " + label);
   ObjectSetInteger(0, BotButton(gold), OBJPROP_BGCOLOR, back);
  }

void PaintBotButtons()
  {
   if(OnVps())
      return;
   PaintBotButton(true);
   PaintBotButton(false);
   ChartRedraw();
  }

bool CreateBotButton(const bool gold)
  {
   const string button = BotButton(gold);
   ObjectDelete(0, button);
   if(!ObjectCreate(0, button, OBJ_BUTTON, 0, 0, 0))
      return false;
   ObjectSetInteger(0, button, OBJPROP_CORNER, CORNER_RIGHT_UPPER);
   ObjectSetInteger(0, button, OBJPROP_XDISTANCE, 340);
   ObjectSetInteger(0, button, OBJPROP_YDISTANCE, gold ? 30 : 78);
   ObjectSetInteger(0, button, OBJPROP_XSIZE, 320);
   ObjectSetInteger(0, button, OBJPROP_YSIZE, 40);
   ObjectSetString(0, button, OBJPROP_FONT, "Arial");
   ObjectSetInteger(0, button, OBJPROP_FONTSIZE, 11);
   ObjectSetInteger(0, button, OBJPROP_COLOR, clrWhite);
   ObjectSetInteger(0, button, OBJPROP_SELECTABLE, false);
   ObjectSetInteger(0, button, OBJPROP_STATE, BotSaved(gold));
   return true;
  }

bool CreateBotButtons()
  {
   if(OnVps())
      return true;
   const bool created = CreateBotButton(true) && CreateBotButton(false);
   PaintBotButtons();
   return created;
  }

void OnChartEvent(const int id, const long &lparam, const double &dparam, const string &sparam)
  {
   if(id != CHARTEVENT_OBJECT_CLICK || (sparam != BotButton(true) && sparam != BotButton(false)))
      return;
   const bool gold = sparam == BotButton(true);
   const bool on = BotPressed(gold) && BotReady(gold); // OFF is always accepted, ON only with valid settings
   SaveBot(gold, on);
   ObjectSetInteger(0, BotButton(gold), OBJPROP_STATE, on);
   if(setupReady)
      Tell(BotStatus() + (on ? "Waiting for the next check" : "No new orders for the market that is off"));
   PrintFormat("MIRACLE: %s bot is %s", gold ? "gold" : "bitcoin", on ? "switched ON by the user" : "OFF");
   PaintBotButtons();
  }

//--- execution ---------------------------------------------------------------
// Answers that prove the broker opened nothing. Timeouts and lost connections are not here.
bool BrokerRefused(const uint code)
  {
   switch(code)
     {
      case TRADE_RETCODE_REQUOTE:
      case TRADE_RETCODE_REJECT:
      case TRADE_RETCODE_INVALID:
      case TRADE_RETCODE_INVALID_VOLUME:
      case TRADE_RETCODE_INVALID_PRICE:
      case TRADE_RETCODE_INVALID_STOPS:
      case TRADE_RETCODE_TRADE_DISABLED:
      case TRADE_RETCODE_MARKET_CLOSED:
      case TRADE_RETCODE_NO_MONEY:
      case TRADE_RETCODE_PRICE_CHANGED:
      case TRADE_RETCODE_PRICE_OFF:
      case TRADE_RETCODE_TOO_MANY_REQUESTS:
      case TRADE_RETCODE_SERVER_DISABLES_AT:
      case TRADE_RETCODE_CLIENT_DISABLES_AT:
      case TRADE_RETCODE_INVALID_FILL:
      case TRADE_RETCODE_LIMIT_VOLUME:
         return true;
     }
   return false;
  }

// Open trades in this market. One that the bot did not open counts as full, so the bot stays out beside it.
int OpenTrades(const string symbol)
  {
   int found = 0;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      if(PositionGetTicket(i) == 0)
         return INT_MAX; // could not be read
      if(PositionGetString(POSITION_SYMBOL) != symbol)
         continue;
      if(PositionGetInteger(POSITION_MAGIC) != MagicNumber || PositionGetDouble(POSITION_SL) <= 0.0)
         return INT_MAX;
      found++;
     }
   return found;
  }

// More than one only for gold, on a demo account that keeps every trade apart. A netting account would merge them.
int MostTrades(const string symbol)
  {
   if(symbol != GoldSymbol || AccountInfoInteger(ACCOUNT_TRADE_MODE) != ACCOUNT_TRADE_MODE_DEMO ||
      AccountInfoInteger(ACCOUNT_MARGIN_MODE) != ACCOUNT_MARGIN_MODE_RETAIL_HEDGING)
      return 1;
   return (int)MathMax(1, MathMin(10, MaxGoldTrades));
  }

// The margin level this order would leave, counting every open trade on the account, also those the bot did not open.
// With no open trade MT5 reports a level of 0, so the level is worked out here instead of read.
bool MarginAllows(const ENUM_ORDER_TYPE type, const string symbol, const double volume, const double price)
  {
   double needed;
   if(!OrderCalcMargin(type, symbol, volume, price, needed) || !MathIsValidNumber(needed) || needed < 0.0)
      return false; // unknown margin is not a reason to trade
   const double equity = AccountInfoDouble(ACCOUNT_EQUITY);
   const double after = AccountInfoDouble(ACCOUNT_MARGIN) + needed;
   if(equity <= 0.0 || needed > AccountInfoDouble(ACCOUNT_MARGIN_FREE))
      return false;
   return after <= 0.0 || equity / after * 100.0 >= MathMax(100.0, MinMarginLevel);
  }

void Execute(const string id, const string side, const string symbol, double volume, const double sl, const double tp, const int risk, const int most)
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
   if(!ExecutionAccountMatches() || !Traded(symbol) || StringLen(id) != 12 ||
      OpenTrades(symbol) >= MathMax(1, MathMin(most, MostTrades(symbol))) || OrdersTotal() > 0)
     {
      ReportFailure(id, "account, symbol, or open exposure check failed");
      return;
     }
   const double step = SymbolInfoDouble(symbol, SYMBOL_VOLUME_STEP);
   const double minimum = SymbolInfoDouble(symbol, SYMBOL_VOLUME_MIN);
   const double maximum = MathMin(Contracts * 0.01, SymbolInfoDouble(symbol, SYMBOL_VOLUME_MAX)) + 1e-9;
   if(!MathIsValidNumber(volume) || step <= 0.0 || volume < minimum || volume > maximum ||
      MathAbs(volume / step - MathRound(volume / step)) > 1e-7)
     {
      ReportFailure(id, "volume outside the broker lot grid or configured cap");
      return;
     }
   MqlTick tick;
   if(!SymbolInfoTick(symbol, tick) || TimeTradeServer() - tick.time > 30 ||
      tick.ask < tick.bid || tick.ask - tick.bid > SpreadLimit(symbol))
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
      -estimatedProfit > MaxLossAtStop * MathMax(1.0, volume * 100.0) || !trade.SetTypeFillingBySymbol(symbol) ||
      !ExecutionAccountMatches())
     {
      ReportFailure(id, "estimated stop loss or broker execution check failed");
      return;
     }
   if(!MarginAllows(buy ? ORDER_TYPE_BUY : ORDER_TYPE_SELL, symbol, volume, buy ? ask : bid))
     {
      ReportFailure(id, "not enough margin for another trade");
      return;
     }
   double worst;
   if(!DailyLimitAllows(worst) || worst + estimatedProfit < -DayLossLimit())
     {
      ReportFailure(id, "daily loss limit or profit target");
      return;
     }
   // The agent's level for this order. The user's own limit above always applies as well.
   if(worst + estimatedProfit < -dayStart * risk / 100.0)
     {
      ReportFailure(id, "today's loss would pass the agent's level of " + IntegerToString(risk) + "%");
      return;
     }
   if(!BotEnabled(symbol == GoldSymbol))
     {
      ReportFailure(id, "this market's bot is switched off or not set up");
      return;
     }
   trade.SetExpertMagicNumber(MagicNumber);
   trade.SetDeviationInPoints(MaxSlippagePoints);
   const string comment = "nx:" + id;
   const bool sent = buy ? trade.Buy(volume, symbol, 0.0, sl, tp, comment) : trade.Sell(volume, symbol, 0.0, sl, tp, comment);
   const uint code = trade.ResultRetcode();
   if(sent && (code == TRADE_RETCODE_DONE || code == TRADE_RETCODE_DONE_PARTIAL))
      ReportFill(id, trade.ResultPrice(), trade.ResultDeal());
   else if(BrokerRefused(code))
      ReportFailure(id, "broker refused the order, MT5 retcode " + IntegerToString(code));
   else
      PrintFormat("Verify broker history before any further order. Order %s, MT5 retcode %u.", id, code);
  }

bool ParseOrder(const string text, string &id, string &side, string &symbol, double &volume, double &sl, double &tp, int &risk, int &most)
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
   risk = 5; // the lowest level, also when the server sends none
   most = 1; // open trades allowed in this market, one when the server sends none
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
      else if(key == "risk")
         risk = (int)StringToInteger(value);
      else if(key == "most")
         most = (int)StringToInteger(value);
     }
   return id != "" && side != "" && symbol != "" && risk > 0 && risk <= 50;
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
      if(!Traded(HistoryDealGetString(deal, DEAL_SYMBOL)) ||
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

//--- market reports ----------------------------------------------------------
// The server decides from this account's own prices. Only a market whose button is ON
// is reported, so a market that is OFF gets no decisions and no orders.
string PriceText(const string symbol, const double value)
  {
   return DoubleToString(value, (int)SymbolInfoInteger(symbol, SYMBOL_DIGITS));
  }

// Closed one-minute candles, oldest first, in UTC. Empty when the history is missing or unusable.
string CandlesJson(const string symbol, const long nowUtc, const long offset)
  {
   MqlRates rates[];
   const int count = CopyRates(symbol, PERIOD_M1, 1, 70, rates); // shift 1 excludes the forming candle
   if(count < 61)
      return "";
   string bars = "";
   long previous = 0;
   for(int i = 0; i < count; i++)
     {
      const long stamp = (long)rates[i].time - offset;
      if(stamp <= previous || stamp + 60 > nowUtc || rates[i].tick_volume < 0 ||
         !MathIsValidNumber(rates[i].open) || !MathIsValidNumber(rates[i].close) ||
         !MathIsValidNumber(rates[i].high) || !MathIsValidNumber(rates[i].low) ||
         rates[i].low <= 0 || rates[i].low > MathMin(rates[i].open, rates[i].close) ||
         rates[i].high < MathMax(rates[i].open, rates[i].close))
         return "";
      previous = stamp;
      bars += (i > 0 ? "," : "") + "{\"time\":" + IntegerToString(stamp) +
              ",\"open\":" + PriceText(symbol, rates[i].open) + ",\"high\":" + PriceText(symbol, rates[i].high) +
              ",\"low\":" + PriceText(symbol, rates[i].low) + ",\"close\":" + PriceText(symbol, rates[i].close) +
              ",\"volume\":" + IntegerToString(rates[i].tick_volume) + "}";
     }
   return ",\"candles\":[" + bars + "]";
  }

datetime sentGoldBar = 0, sentBitcoinBar = 0; // newest candle the server already has

void SendMarket(const bool gold)
  {
   const string symbol = BotSymbol(gold);
   long nowUtc = (long)TimeGMT();
   const long brokerNow = (long)TimeTradeServer();
   // Broker times use the broker's own zone, so the current offset is removed.
   const long offset = (long)MathRound((brokerNow - nowUtc) / 900.0) * 900;
   if(nowUtc <= 0 || brokerNow <= 0 || MathAbs(offset) > 14 * 3600 || MathAbs(brokerNow - nowUtc - offset) > 60)
     {
      Print("MIRACLE: check this computer's clock. No prices were sent.");
      return;
     }
   MqlTick tick;
   if(!SymbolInfoTick(symbol, tick) || !MathIsValidNumber(tick.bid) || !MathIsValidNumber(tick.ask) ||
      tick.bid <= 0.0 || tick.ask < tick.bid || brokerNow - (long)tick.time > 90)
      return; // closed or quiet market
   // A slow computer clock must not make the broker's newest candle look like the future.
   nowUtc = MathMax(nowUtc, (long)tick.time - offset);
   const datetime newest = iTime(symbol, PERIOD_M1, 1);
   string candles = "";
   if(newest > 0 && newest != (gold ? sentGoldBar : sentBitcoinBar))
      candles = CandlesJson(symbol, nowUtc, offset);
   const string body = "{\"symbol\":\"" + WireName(symbol) + "\",\"sentAt\":" + IntegerToString(nowUtc) +
                       ",\"quote\":{\"bid\":" + PriceText(symbol, tick.bid) + ",\"ask\":" + PriceText(symbol, tick.ask) +
                       ",\"time\":" + IntegerToString((long)tick.time - offset) + "}" +
                       ",\"account\":{\"dayStart\":" + DoubleToString(dayStart, 2) +
                       ",\"lossPercent\":" + IntegerToString((int)MaxDailyLossPercent) + "}" + candles + "}";
   string response;
   const int status = Call("POST", "/market", body, response);
   if(status != 200)
     {
      PrintFormat("MIRACLE: %s prices were not accepted (%d): %s", symbol, status, OneLine(response));
      return;
     }
   datetime known = gold ? sentGoldBar : sentBitcoinBar;
   if(candles != "")
      known = newest;
   else if(StringFind(response, "CANDLES") == 0)
      known = 0; // for example after a server restart: send them with the next report
   if(gold)
      sentGoldBar = known;
   else
      sentBitcoinBar = known;
  }

// Broker prices move in fixed steps; an order with a price between two steps is refused.
double OnPriceGrid(const string symbol, const double price)
  {
   const double tickSize = SymbolInfoDouble(symbol, SYMBOL_TRADE_TICK_SIZE);
   return tickSize <= 0.0 ? price : NormalizeDouble(MathRound(price / tickSize) * tickSize, (int)SymbolInfoInteger(symbol, SYMBOL_DIGITS));
  }

void PollOnce()
  {
   string response;
   const int status = Call("POST", "/next", "", response);
   if(status != 200)
     {
      Tell(status == 503 ? "MIRACLE 1.17 | Railway execution unavailable (HTTP 503)"
               : status == -1 ? "MIRACLE 1.17 | Check WebRequest URL permission and network"
               : "MIRACLE 1.17 | Execution request rejected (HTTP " + IntegerToString(status) + ")");
      PrintFormat("NexusBridge: poll failed (%d): %s", status, OneLine(response));
      return;
     }
   if(keyIsNew)
     {
      SaveKey(botSecret);
      keyIsNew = false;
     }
   Tell(BotStatus() + "Execution server responded");
   if(StringFind(response, "RECONCILE ") == 0)
     {
      ReconcileFill(StringSubstr(response, 10, 12));
      return;
     }
   string id, side, symbol;
   double volume, sl, tp;
   int risk, most;
   if(StringFind(response, "NONE") == 0 || !ParseOrder(response, id, side, symbol, volume, sl, tp, risk, most))
      return;
   if(symbol == GOLD)
      symbol = GoldSymbol;
   PrintFormat("NexusBridge: executing order %s (%s %s %.2f), agent's daily loss level %d%%", id, side, symbol, volume, risk);
   Execute(id, side, symbol, volume, OnPriceGrid(symbol, sl), OnPriceGrid(symbol, tp), risk, most);
  }

//--- closed-trade results (feeds the server's daily loss limit) -------------------
string ReportedKey(const ulong positionId)
  {
   return "nx_rep_" + IntegerToString(botLogin) + "_" + IntegerToString((long)positionId);
  }

string OrderIdOfPosition(const ulong positionId)
  {
   if(!HistorySelectByPosition(positionId))
      return "";
   for(int i = 0; i < HistoryDealsTotal(); i++)
     {
      const ulong ticket = HistoryDealGetTicket(i);
      if((ENUM_DEAL_ENTRY)HistoryDealGetInteger(ticket, DEAL_ENTRY) != DEAL_ENTRY_IN ||
         HistoryDealGetInteger(ticket, DEAL_MAGIC) != MagicNumber)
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
      const ENUM_DEAL_ENTRY entry = (ENUM_DEAL_ENTRY)HistoryDealGetInteger(ticket, DEAL_ENTRY);
      if(!Traded(HistoryDealGetString(ticket, DEAL_SYMBOL)) || (entry != DEAL_ENTRY_OUT && entry != DEAL_ENTRY_OUT_BY))
         continue; // the opening deal is checked in OrderIdOfPosition
      const ulong positionId = (ulong)HistoryDealGetInteger(ticket, DEAL_POSITION_ID);
      if(GlobalVariableCheck(ReportedKey(positionId)) || PositionStillOpen(positionId))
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
         GlobalVariableSet(ReportedKey(positions[k]), 1.0);
     }
  }

//--- candle trailing stop ----------------------------------------------------
// Protects open positions even while the button is off or the day is paused.
// The stop only ever moves toward less loss or more locked profit.
void TrailPosition(const ulong ticket)
  {
   const string symbol = PositionGetString(POSITION_SYMBOL);
   const datetime opened = iTime(symbol, _Period, 0); // open of the forming candle, so the close of the last one
   const double low = iLow(symbol, _Period, 1);
   const double high = iHigh(symbol, _Period, 1);
   const double tickSize = SymbolInfoDouble(symbol, SYMBOL_TRADE_TICK_SIZE);
   const int digits = (int)SymbolInfoInteger(symbol, SYMBOL_DIGITS);
   MqlTick tick;
   if(opened <= 0 || low <= 0.0 || high < low || tickSize <= 0.0 || !SymbolInfoTick(symbol, tick) ||
      tick.bid <= 0.0 || tick.ask < tick.bid || (datetime)PositionGetInteger(POSITION_TIME) >= opened)
      return; // no data, or no candle has closed since this position opened
   const double distance = SymbolInfoDouble(symbol, SYMBOL_POINT) *
                           (double)MathMax(SymbolInfoInteger(symbol, SYMBOL_TRADE_STOPS_LEVEL),
                                           SymbolInfoInteger(symbol, SYMBOL_TRADE_FREEZE_LEVEL));
   const double current = PositionGetDouble(POSITION_SL);
   double stop;
   if(PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY)
     {
      stop = NormalizeDouble(MathFloor(low / tickSize + 1e-7) * tickSize, digits);
      if(stop < current + tickSize / 2 || tick.bid - stop <= distance)
         return;
     }
   else
     {
      // A sell closes at the ask while candles show the bid, so the spread is added to the high.
      stop = NormalizeDouble(MathCeil((high + tick.ask - tick.bid) / tickSize - 1e-7) * tickSize, digits);
      if((current > 0.0 && stop > current - tickSize / 2) || stop - tick.ask <= distance)
         return;
     }
   if(trade.PositionModify(ticket, stop, PositionGetDouble(POSITION_TP)) && trade.ResultRetcode() == TRADE_RETCODE_DONE)
      PrintFormat("MIRACLE: %s stop moved with the candle from %s to %s", symbol, DoubleToString(current, digits), DoubleToString(stop, digits));
   else
      PrintFormat("MIRACLE: %s stop was not moved, MT5 retcode %u. It will be tried again.", symbol, trade.ResultRetcode());
  }

void TrailStops()
  {
   if(!TrailWithCandle || !setupReady || !ExecutionAccountMatches() || !TerminalInfoInteger(TERMINAL_CONNECTED) ||
      !TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) || !MQLInfoInteger(MQL_TRADE_ALLOWED) || !AccountInfoInteger(ACCOUNT_TRADE_EXPERT))
      return;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      const ulong ticket = PositionGetTicket(i);
      if(ticket > 0 && Traded(PositionGetString(POSITION_SYMBOL)) && PositionGetInteger(POSITION_MAGIC) == MagicNumber)
         TrailPosition(ticket);
     }
  }

// Seconds until gold's last trading session of the week ends. -1 on other days or when the broker gives no schedule.
long SecondsToWeekend()
  {
   MqlDateTime now;
   if(GoldSymbol == "" || !TimeToStruct(TimeTradeServer(), now) || now.day_of_week != FRIDAY)
      return -1;
   long last = -1;
   datetime from, to;
   for(uint i = 0; SymbolInfoSessionTrade(GoldSymbol, FRIDAY, i, from, to); i++)
      last = MathMax(last, (long)to);
   const long left = last - (now.hour * 3600 + now.min * 60 + now.sec);
   return last < 0 || left < 0 ? -1 : left;
  }

bool WeekendWithin(const int minutes)
  {
   const long left = SecondsToWeekend();
   return CloseGoldFriday && left >= 0 && left <= minutes * 60;
  }

void CloseGoldBeforeWeekend()
  {
   if(!WeekendWithin(10) || !setupReady || !ExecutionAccountMatches() || !TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) ||
      !MQLInfoInteger(MQL_TRADE_ALLOWED) || !AccountInfoInteger(ACCOUNT_TRADE_EXPERT))
      return;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      const ulong ticket = PositionGetTicket(i);
      if(ticket == 0 || PositionGetString(POSITION_SYMBOL) != GoldSymbol || PositionGetInteger(POSITION_MAGIC) != MagicNumber)
         continue;
      if(trade.PositionClose(ticket) && trade.ResultRetcode() == TRADE_RETCODE_DONE)
         Print("MIRACLE: gold trade closed before the weekend");
      else
         PrintFormat("MIRACLE: gold trade was not closed before the weekend, MT5 retcode %u. It will be tried again.", trade.ResultRetcode());
     }
  }

// Acts when either market starts a new candle. The timer repeats anything that could not be done then.
void OnTick()
  {
   static datetime bitcoinBar = 0, goldBar = 0;
   if(!setupReady)
      return;
   const datetime bitcoin = iTime(BitcoinSymbol, _Period, 0);
   const datetime gold = iTime(GoldSymbol, _Period, 0);
   if(bitcoin == bitcoinBar && gold == goldBar)
      return;
   bitcoinBar = bitcoin;
   goldBar = gold;
   TrailStops();
  }
//--- lifecycle ---------------------------------------------------------------
bool signatureOk = false;
string lastIssues = "";

// Repeated by the timer until it passes, for example when MT5 logs in after the EA loads.
bool OtherBotRunning()
  {
   for(long chart = ChartFirst(); chart >= 0; chart = ChartNext(chart))
     {
      const string name = ChartGetString(chart, CHART_EXPERT_NAME);
      if(chart != ChartID() && (StringFind(name, "MiracleMT5Setup") == 0 || StringFind(name, "MiracleMT5Execution") == 0))
         return true;
     }
   return false;
  }

bool CheckSetup()
  {
   LoadIdentity();
   ResolveSymbols();
   string issues = "";
   if(!signatureOk) issues += "\nSignature self-test failed";
   if(ServerUrl != "https://nexus-pay-ai-production.up.railway.app") issues += "\nServerUrl: incorrect Railway URL";
   if(StringLen(botSecret) != 64) issues += "\nSharedSecret: paste the 64-character key. Once per account is enough";
   else if(!ValidKey(botSecret)) issues += "\nSharedSecret: invalid format";
   if(!Traded(_Symbol)) issues += "\nChart: open it on this broker's bitcoin or gold symbol";
   if(BitcoinSymbol != "" && BitcoinSymbol == GoldSymbol) issues += "\nBitcoinSymbols and GoldSymbols must differ";
   if(BotIssue(true) != "" && BotIssue(false) != "")
      issues += "\nNo market is ready: check the symbol names, MaxSpreadGold and MaxSpreadPrice";
   if(OtherBotRunning()) issues += "\nAnother MIRACLE trading bot is on another chart. Keep one only, it has both buttons";
   if(botLogin <= 0 || botLogin != AccountInfoInteger(ACCOUNT_LOGIN)) issues += "\nExecutionLogin: missing or different account";
   if(!ServerAllowed() || StringFind(AllowedServers, "\"") >= 0 ||
      StringFind(AllowedServers, "\\") >= 0 || StringFind(AllowedServers, "\n") >= 0)
      issues += "\nAllowedServers: this broker server is not in the list: " + AccountInfoString(ACCOUNT_SERVER);
   if(AccountInfoInteger(ACCOUNT_TRADE_MODE) == ACCOUNT_TRADE_MODE_REAL && !AllowRealAccount)
      issues += "\nLive account locked (AllowRealAccount=false)";
   if(!ExecutionAccountMatches()) issues += "\nAccount or chart not authorized";
   if(PollSeconds < 10) issues += "\nPollSeconds: minimum 10";
   if(MaxSlippagePoints < 0) issues += "\nMaxSlippagePoints: negative";
   if(Contracts < 1 || Contracts > 100) issues += "\nContracts: choose from 1 to 100";
   if(MaxLossAtStop <= 0) issues += "\nMaxLossAtStop: missing loss limit";
   if(issues != "")
     {
      string message = "MIRACLE 1.17 | SETUP ONLY | NO ORDERS | F7: Inputs" + issues;
      Comment(message);
      if(issues != lastIssues)
         Print(message);
      lastIssues = issues;
      return false;
     }
   lastIssues = "";
   setupReady = true;
   CreateBotButtons(); // the account may have been unknown when they were first drawn
   Tell(BotStatus() + "Local settings valid");
   PrintFormat("NexusBridge started on a %s account. Allow %s under Tools > Options > Expert Advisors > Allow WebRequest.",
               AccountMode(), ServerUrl);
   return true;
  }

int OnInit()
  {
   setupReady = false;
   lastIssues = "";
   BitcoinSymbol = "";
   GoldSymbol = ""; // the account may have changed to another broker
   sentGoldBar = 0;
   sentBitcoinBar = 0;
   EventKillTimer();
   MathSrand((int)(TimeLocal() ^ GetTickCount()));
   signatureOk = SelfTestSignature();
   LoadIdentity(); // the buttons belong to an account
   if(!CreateBotButtons() || !EventSetTimer(MathMax(PollSeconds, 10)))
      return INIT_FAILED;
   CheckSetup();
   return INIT_SUCCEEDED;
  }

void OnDeinit(const int reason)
  {
   setupReady = false;
   Comment("");
   EventKillTimer();
   ObjectDelete(0, BotButton(true));
   ObjectDelete(0, BotButton(false));
   if(reason == REASON_REMOVE || reason == REASON_CHARTCLOSE)
     {
      SaveBot(true, false); // adding the EA again later must not start it by itself
      SaveBot(false, false);
     }
  }

void OnTimer()
  {
   if(!OnVps() && (ObjectFind(0, BotButton(true)) < 0 || ObjectFind(0, BotButton(false)) < 0))
      CreateBotButtons();
   if(!setupReady && !CheckSetup())
      return;
   ResolveSymbols(); // one market can become available after the other
   if(!ExecutionAccountMatches())
     {
      Tell("MIRACLE 1.17 | Account, server or symbol mismatch");
      return;
     }
   if(!TerminalInfoInteger(TERMINAL_CONNECTED))
     {
      Tell("MIRACLE 1.17 | MT5 disconnected from broker");
      return;
     }
   TrailStops();
   CloseGoldBeforeWeekend();
   ReportClosedPositions();
   if(!BotEnabled(true) && !BotEnabled(false))
     {
      PaintBotButtons();
      Tell(BotStatus() + "No new orders");
      return;
     }
   double worst;
   const bool allowed = DailyLimitAllows(worst);
   PaintBotButtons(); // shows the pause, and clears it on the next broker day
   if(!allowed)
     {
      const DAY_PAUSE pause = DailyPause();
      Tell(pause == DAY_LOSS ? BotStatus() + "Daily loss limit reached. Resumes next broker day" :
              pause == DAY_PROFIT ? BotStatus() + "Daily profit target reached. Resumes next broker day" :
              BotStatus() + "Today's result is unavailable. No new orders");
      return;
     }
   if(TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) &&
      MQLInfoInteger(MQL_TRADE_ALLOWED) && AccountInfoInteger(ACCOUNT_TRADE_EXPERT))
     {
      if(BotEnabled(true) && !WeekendWithin(30))
         SendMarket(true);
      if(BotEnabled(false))
         SendMarket(false);
      PollOnce();
     }
   else
      Tell("MIRACLE 1.17 | Algorithmic trading permission is disabled");
  }
