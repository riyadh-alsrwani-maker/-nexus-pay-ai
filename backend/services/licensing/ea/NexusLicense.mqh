// NexusLicense.mqh - client-side license check for NexusGridAI Pro.
// The EA sends the customer code + MT5 account + device fingerprint to the
// license server over HTTPS. First activation binds the code to that one
// account/device; any other account/device is rejected by the server.
// No secrets live in the EA. The customer must allow the license server URL
// in MT5: Tools > Options > Expert Advisors > Allow WebRequest for listed URL.
#property strict

input string InpLicenseCode = "";                 // كود الترخيص الخاص بك
input string InpLicenseServer = "https://license.miracle.example"; // خادم الترخيص
input int    InpLicenseCheckHours = 6;            // إعادة تحقق كل كم ساعة

datetime g_license_last_ok = 0;
bool     g_license_ok = false;

string NexusDeviceFingerprint()
{
   // Stable-ish per machine: terminal data path + OS account name hash input.
   // The server stores only a hash of this value.
   return TerminalInfoString(TERMINAL_DATA_PATH) + "|" + TerminalInfoString(TERMINAL_NAME);
}

bool NexusLicenseCheck()
{
   if(StringLen(InpLicenseCode) < 10) { Print("NexusLicense: أدخل كود الترخيص"); return false; }
   string body = "{\"code\":\"" + InpLicenseCode + "\",\"mt5Account\":\"" +
                 IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)) +
                 "\",\"deviceFingerprint\":\"" + NexusDeviceFingerprint() + "\"}";
   char data[]; StringToCharArray(body, data, 0, WHOLE_ARRAY, CP_UTF8);
   ArrayResize(data, ArraySize(data) - 1);
   char result[]; string headers;
   int res = WebRequest("POST", InpLicenseServer + "/license/validate",
                        "Content-Type: application/json\r\n", 5000, data, result, headers);
   if(res == 200)
   {
      string resp = CharArrayToString(result);
      if(StringFind(resp, "\"ok\":true") >= 0)
      {
         g_license_ok = true; g_license_last_ok = TimeGMT();
         GlobalVariableSet("NexusLicenseLastOk", (double)g_license_last_ok);
         return true;
      }
      Print("NexusLicense rejected: ", resp);
      g_license_ok = false;
      return false;
   }
   // Offline grace: allow up to 72h since last server-confirmed success.
   // Server time is authoritative on the next successful check; local clock
   // tampering only delays the inevitable online re-validation.
   double last = GlobalVariableCheck("NexusLicenseLastOk") ?
                 GlobalVariableGet("NexusLicenseLastOk") : 0;
   if(last > 0 && TimeGMT() - (datetime)last < 72 * 3600)
   {
      Print("NexusLicense: offline grace mode");
      return true;
   }
   Print("NexusLicense: server unreachable and offline grace expired, res=", res);
   return false;
}

bool NexusLicenseDue()
{
   return (!g_license_ok) ||
          (TimeGMT() - g_license_last_ok >= InpLicenseCheckHours * 3600);
}
// Usage in EA: in OnInit, if(!NexusLicenseCheck()) return INIT_FAILED;
// In OnTick, if(NexusLicenseDue() && !NexusLicenseCheck()) stop opening
// new trades (existing positions keep their broker-side stops).
