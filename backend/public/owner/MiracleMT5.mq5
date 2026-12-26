#property version "1.21"
#property description "MIRACLE MT5 read-only feed: account ID, equity, connection, quote and H1 candles. No order functions."

input string ReadToken = "";
const string StatusUrl = "https://nexus-pay-ai-production.up.railway.app/api/mt5/read/heartbeat";

string JsonSafeName(const string value)
{
   string safe = "";
   for(int i = 0; i < StringLen(value); i++)
   {
      ushort c = StringGetCharacter(value, i);
      if((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') ||
         (c >= '0' && c <= '9') || c == ' ' || c == '.' || c == '-' || c == '_' || c == '#')
         safe += StringSubstr(value, i, 1);
   }
   return safe;
}

// Broker timestamps use broker time. TimeCurrent() may be the last tick
// before a weekend, so use the estimated trade clock for the current offset.
// Historical bars spanning a DST change may differ by one hour.
string MarketSnapshot(const long nowUtc)
{
   const long brokerNow = (long)TimeTradeServer();
   if(brokerNow <= 0)
      return "";
   const long offset = (long)MathRound((brokerNow - nowUtc) / 900.0) * 900;
   if(MathAbs(offset) > 14 * 3600 || MathAbs(brokerNow - nowUtc - offset) > 60)
      return "";

   string fields = "";
   MqlTick tick;
   if(SymbolInfoTick(_Symbol, tick) && tick.time > 0 &&
      MathIsValidNumber(tick.ask) && MathIsValidNumber(tick.bid) &&
      tick.bid > 0 && tick.ask >= tick.bid)
   {
      fields = ",\"quote\":{\"bid\":" + DoubleToString(tick.bid, _Digits) +
               ",\"ask\":" + DoubleToString(tick.ask, _Digits) +
               ",\"time\":" + IntegerToString((long)tick.time - offset) + "}";
   }

   // Shift 1 excludes the forming candle. CopyRates writes oldest first.
   // 300 bars warm up the EMA 20/50 cross; 100 is enough for the other rules.
   MqlRates rates[];
   const int count = CopyRates(_Symbol, PERIOD_H1, 1, 300, rates);
   if(count < 100)
      return fields;
   string bars = "";
   long previous = 0;
   for(int i = 0; i < count; i++)
   {
      const long stamp = (long)rates[i].time - offset;
      if(stamp <= previous || stamp + 3600 > nowUtc || rates[i].tick_volume < 0 ||
         !MathIsValidNumber(rates[i].open) || !MathIsValidNumber(rates[i].close) ||
         !MathIsValidNumber(rates[i].high) || !MathIsValidNumber(rates[i].low) ||
         rates[i].low <= 0 || rates[i].low > MathMin(rates[i].open, rates[i].close) ||
         rates[i].high < MathMax(rates[i].open, rates[i].close))
         return fields;
      previous = stamp;
      if(i > 0)
         bars += ",";
      bars += "{\"time\":" + IntegerToString(stamp) +
              ",\"open\":" + DoubleToString(rates[i].open, _Digits) +
              ",\"high\":" + DoubleToString(rates[i].high, _Digits) +
              ",\"low\":" + DoubleToString(rates[i].low, _Digits) +
              ",\"close\":" + DoubleToString(rates[i].close, _Digits) +
              ",\"volume\":" + IntegerToString(rates[i].tick_volume) + "}";
   }
   return fields + ",\"candles\":[" + bars + "]";
}

long initialLogin;
string initialServer;

int OnInit()
{
   if(StringLen(ReadToken) != 64)
   {
      Print("MIRACLE status: a 64-character read token is required.");
      return INIT_PARAMETERS_INCORRECT;
   }
   for(int i = 0; i < 64; i++)
      if(StringFind("0123456789abcdefABCDEF", StringSubstr(ReadToken, i, 1)) < 0)
         return INIT_PARAMETERS_INCORRECT;
   initialLogin = AccountInfoInteger(ACCOUNT_LOGIN);
   initialServer = AccountInfoString(ACCOUNT_SERVER);
   if(initialLogin <= 0 || StringLen(initialServer) == 0 || JsonSafeName(initialServer) != initialServer)
      return INIT_FAILED;
   if(!EventSetTimer(60))
      return INIT_FAILED;
   OnTimer();
   return INIT_SUCCEEDED;
}

void OnDeinit(const int reason)
{
   EventKillTimer();
}

void OnTimer()
{
   if(AccountInfoInteger(ACCOUNT_LOGIN) != initialLogin || AccountInfoString(ACCOUNT_SERVER) != initialServer)
      return;
   const double equity = AccountInfoDouble(ACCOUNT_EQUITY);
   const long nowUtc = (long)TimeGMT();
   if(!MathIsValidNumber(equity) || nowUtc <= 0)
      return;
   string server = JsonSafeName(initialServer);
   string symbol = JsonSafeName(_Symbol);
   long tradeMode = AccountInfoInteger(ACCOUNT_TRADE_MODE);
   string mode = tradeMode == ACCOUNT_TRADE_MODE_REAL ? "real" :
                 tradeMode == ACCOUNT_TRADE_MODE_DEMO ? "demo" : "contest";
   string connected = TerminalInfoInteger(TERMINAL_CONNECTED) ? "true" : "false";
   string content = "{\"server\":\"" + server + "\",\"symbol\":\"" + symbol +
                    "\",\"accountMode\":\"" + mode + "\",\"terminalConnected\":" + connected +
                    ",\"accountId\":\"" + IntegerToString(initialLogin) + "\"" +
                    ",\"equity\":" + DoubleToString(equity, 8) +
                    ",\"sentAt\":" + IntegerToString(nowUtc);
   if(connected == "true")
      content += MarketSnapshot(nowUtc);
   content += "}";
   if(AccountInfoInteger(ACCOUNT_LOGIN) != initialLogin || AccountInfoString(ACCOUNT_SERVER) != initialServer)
      return;
   string headers = "Content-Type: application/json\r\nAuthorization: Bearer " + ReadToken + "\r\n";
   char body[], response[];
   string responseHeaders;
   int length = StringToCharArray(content, body, 0, WHOLE_ARRAY, CP_UTF8);
   if(length <= 1)
      return;
   ArrayResize(body, length - 1);
   ResetLastError();
   int code = WebRequest("POST", StatusUrl, headers, 5000, body, response, responseHeaders);
   if(code == 204)
      Print("MIRACLE status: heartbeat received (204).");
   else
      PrintFormat("MIRACLE status: heartbeat failed (HTTP %d, MT5 error %d).", code, GetLastError());
}
