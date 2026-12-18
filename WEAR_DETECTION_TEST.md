# Connected band wear-detection test

Open **Band → Open wear detection test** in the Android app.

1. Connect/authenticate the band ending **88:87** using the normal Band page.
2. Wait for syncing to finish, open the test, and tap **Start test on connected band**.
3. Keep the band on your wrist until the screen receives a state, then take it
   off and put it back on. Look for **ON WRIST → OFF WRIST → ON WRIST**.
4. Stop/close the test, switch to the band ending **9C:5E**, and repeat.
5. The two result cards retain separate observations during the current app
   session. Reopening the modal preserves those results; restarting the app does not.

**Standard wear detection** comes from the authenticated band's
`PwdData.getWearDetectFunction()`. It describes feature support/configuration;
it does not itself prove that live removal notifications are available.

**Live removal reporting** probes `openYM23ProWearReport`. This is a customized
YM23PRO feature in Veepoo protocol 2.3.95.15. A device must respond successfully
and send actual wear reports before the test displays ON/OFF WRIST. An explicit
UNSUPPORT response means this live-report protocol is unsupported. A write
failure or 12-second timeout is inconclusive.

The test runs for up to three minutes in the foreground. A disconnect, device
switch, app backgrounding, or stopping the test invalidates the live state.
Missing notifications are never interpreted as removal. Other SDK operations
that use the connection manager's request gate are blocked while testing;
stop the test before normal syncing or measurements.

Only wear capability, wear state, timestamps and transition counters are shown.
Heart-rate values carried by the vendor report are not displayed or stored.
No test results are uploaded to the attendance backend.

For diagnosis, the native log tag is `WearDetectionTest`:

```powershell
adb -s 10.201.1.219:34749 logcat -s WearDetectionTest:I
```

The physical removal/rewear experiment must be performed on both bands; the
presence of these APIs in the SDK does not guarantee either band's support.
