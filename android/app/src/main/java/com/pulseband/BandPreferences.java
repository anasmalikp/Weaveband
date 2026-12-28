package com.pulseband;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.facebook.react.bridge.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.*;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.*;

/** Only band-confirmed configuration is retained. Never replay settings during reconnect. */
final class BandPreferences {
  private static final String KEY = "pulseband_saved_configuration_v1";
  private final SharedPreferences preferences;

  BandPreferences(Context context) {
    preferences = context.getSharedPreferences("remembered_band_v1", Context.MODE_PRIVATE);
  }

  String address() {
    return preferences.getString("address", null);
  }

  WritableArray workoutFavourites(String scope) throws Exception {
    WritableArray result = Arguments.createArray();
    String stored = preferences.getString("workout_favourites_" + scope, null);
    if (stored == null) return result;
    JSONArray items = decrypt(stored).optJSONArray("items");
    if (items != null) for (int i = 0; i < Math.min(items.length(), 188); i++) {
      String key = items.optString(i);
      try {
        if (com.veepoo.protocol.model.enums.ESportType.valueOf(key) != com.veepoo.protocol.model.enums.ESportType.NONE)
          result.pushString(key);
      } catch (IllegalArgumentException ignored) { }
    }
    return result;
  }

  void saveWorkoutFavourites(String scope, ReadableArray items) throws Exception {
    if (scope == null || scope.length() > 300 || items == null || items.size() > 188)
      throw new IllegalArgumentException("Invalid workout favourites");
    JSONArray result = new JSONArray();
    java.util.HashSet<String> seen = new java.util.HashSet<>();
    for (int i = 0; i < items.size(); i++) {
      if (items.getType(i) != ReadableType.String) continue;
      String key = items.getString(i);
      try {
        if (com.veepoo.protocol.model.enums.ESportType.valueOf(key) != com.veepoo.protocol.model.enums.ESportType.NONE && seen.add(key))
          result.put(key);
      } catch (IllegalArgumentException ignored) { }
    }
    if (!preferences.edit().putString("workout_favourites_" + scope,
        encrypt(new JSONObject().put("items", result))).commit()) throw new Exception("Favourites could not be saved");
  }

  boolean autoReconnect() {
    return preferences.getBoolean("autoReconnect", true);
  }

  void setAutoReconnect(boolean enabled) throws Exception {
    if (!preferences.edit().putBoolean("autoReconnect", enabled).commit())
      throw new Exception("Storage failed");
  }

  private synchronized SecretKey key() throws Exception {
    KeyStore store = KeyStore.getInstance("AndroidKeyStore");
    store.load(null);
    if (!store.containsAlias(KEY)) {
      KeyGenerator generator =
          KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
      generator.init(
          new KeyGenParameterSpec.Builder(
                  KEY, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
              .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
              .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
              .setKeySize(256)
              .build());
      generator.generateKey();
    }
    return (SecretKey) store.getKey(KEY, null);
  }

  private JSONObject record(String mac) throws Exception {
    String stored = preferences.getString("device_" + mac, null);
    if (stored == null) return new JSONObject();
    return decrypt(stored);
  }

  JSONObject decrypt(String stored) throws Exception {
    String[] parts = stored.split("\\.", 2);
    if (parts.length != 2) throw new Exception("Invalid saved data");
    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
    cipher.init(
        Cipher.DECRYPT_MODE,
        key(),
        new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
    return new JSONObject(
        new String(
            cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8));
  }

  String encrypt(JSONObject data) throws Exception {
    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
    cipher.init(Cipher.ENCRYPT_MODE, key());
    byte[] encrypted = cipher.doFinal(data.toString().getBytes(StandardCharsets.UTF_8));
    return Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP)
        + "."
        + Base64.encodeToString(encrypted, Base64.NO_WRAP);
  }

  private void write(String mac, JSONObject data) throws Exception {
    if (!preferences.edit().putString("device_" + mac, encrypt(data)).commit())
      throw new Exception("Storage failed");
  }

  String readAccount() throws Exception {
    String stored = preferences.getString("account_state", null);
    if (stored == null) return null;
    return decrypt(stored).toString();
  }

  private String wellnessScoreKey(String owner, String device) throws Exception {
    if (owner == null || owner.isEmpty() || device == null || device.isEmpty()) throw new Exception("Missing score identity");
    byte[] digest = java.security.MessageDigest.getInstance("SHA-256").digest((owner + "\n" + device).getBytes(StandardCharsets.UTF_8));
    StringBuilder key = new StringBuilder("wellness_scores_");
    for (byte part : digest) key.append(String.format(Locale.US, "%02x", part & 255));
    return key.toString();
  }

  String getWellnessScores(String owner, String device) throws Exception {
    String stored = preferences.getString(wellnessScoreKey(owner, device), null);
    return stored == null ? null : decrypt(stored).toString();
  }

  void saveWellnessScores(String owner, String device, String json) throws Exception {
    if (json == null || json.length() > 128000) throw new Exception("Invalid score response size");
    JSONObject envelope = new JSONObject().put("version", 1).put("owner", owner).put("device", device)
        .put("savedAt", System.currentTimeMillis()).put("result", new JSONObject(json));
    if (!preferences.edit().putString(wellnessScoreKey(owner, device), encrypt(envelope)).commit()) throw new Exception("Score cache could not be saved");
  }

  void writeAccount(String json) throws Exception {
    SharedPreferences.Editor editor = preferences.edit();
    if (json == null || json.trim().isEmpty()) {
      editor.remove("account_state");
    } else {
      editor.putString("account_state", encrypt(new JSONObject(json)));
    }
    if (!editor.commit()) throw new Exception("Storage failed");
  }

  boolean callAlerts() {
    return preferences.getBoolean("call_alerts", false);
  }

  String backgroundWorkout() {
    if (!String.valueOf(address()).equals(preferences.getString("backgroundWorkoutAddress", ""))
        || System.currentTimeMillis() >= preferences.getLong("backgroundWorkoutUntil", 0)) return null;
    return preferences.getString("backgroundWorkoutSport", null);
  }

  long backgroundWorkoutUntil() { return preferences.getLong("backgroundWorkoutUntil", 0); }

  void saveBackgroundWorkout(String sport) {
    if (sport == null) {
      preferences.edit().remove("backgroundWorkoutAddress").remove("backgroundWorkoutSport").remove("backgroundWorkoutUntil").apply();
    } else {
      preferences.edit().putString("backgroundWorkoutAddress", address())
          .putString("backgroundWorkoutSport", sport)
          .putLong("backgroundWorkoutUntil", System.currentTimeMillis() + 24L * 60 * 60 * 1000).apply();
    }
  }

  void setCallAlerts(boolean enabled) throws Exception {
    if (!preferences.edit().putBoolean("call_alerts", enabled).commit())
      throw new Exception("Storage failed");
  }

  String stepValidationTests(String mac) throws Exception {
    String stored = preferences.getString("step_tests_" + mac, null);
    return stored == null ? "[]" : decrypt(stored).getJSONArray("tests").toString();
  }

  void saveStepValidationTests(String mac, String json) throws Exception {
    JSONArray tests = new JSONArray(json);
    if (tests.length() > 20 || json.length() > 100000)
      throw new Exception("Too many step-test records");
    for (int i = 0; i < tests.length(); i++) {
      JSONObject test = tests.getJSONObject(i);
      if (!mac.equals(test.getJSONObject("start").getString("address"))
          || !mac.equals(test.getJSONObject("end").getString("address")))
        throw new Exception("Step-test band identity does not match");
    }
    JSONObject data = new JSONObject().put("tests", tests);
    if (!preferences.edit().putString("step_tests_" + mac, encrypt(data)).commit())
      throw new Exception("Step-test storage failed; retry saving");
  }

  WritableMap healthCache(String mac) throws Exception {
    JSONObject snapshot = healthSnapshot(mac);
    return snapshot == null ? null : Arguments.makeNativeMap(objectMap(snapshot));
  }

  JSONObject healthSnapshot(String mac) throws Exception {
    String stored = preferences.getString("health_" + mac, null);
    return stored == null ? null : decrypt(stored);
  }

  JSONObject widgetProfile(String mac) throws Exception {
    JSONObject settings = record(mac).optJSONObject("settings");
    return settings == null ? null : settings.optJSONObject("profile");
  }

  String widgetName(String mac) throws Exception {
    JSONObject settings = record(mac).optJSONObject("settings");
    String name = settings == null ? "" : settings.optString("bandName", "");
    return name.trim().isEmpty() ? "Band" : name;
  }

  String savedBandName(String mac) {
    try {
      JSONObject settings = record(mac).optJSONObject("settings");
      String name = settings == null ? "" : settings.optString("bandName", "");
      if (!name.trim().isEmpty()) return name;
    } catch (Exception ignored) {}
    return "";
  }

  JSONObject widgetActivity(String mac) throws Exception {
    String stored = preferences.getString("widget_activity_" + mac, null);
    return stored == null ? null : decrypt(stored);
  }

  void saveWidgetActivity(String mac, JSONObject activity) throws Exception {
    if (!mac.equals(address())) throw new Exception("Band changed");
    double steps = activity.optDouble("steps", -1), distance = activity.optDouble("distance", -1), calories = activity.optDouble("calories", -1);
    if (!Double.isFinite(steps) || steps < 0 || steps != Math.floor(steps)
        || !Double.isFinite(distance) || distance < 0 || !Double.isFinite(calories) || calories < 0)
      throw new Exception("Invalid activity");
    if (!preferences.edit().putString("widget_activity_" + mac, encrypt(activity)).commit())
      throw new Exception("Could not save widget reading");
  }

  void saveHealthCache(String mac, JSONObject snapshot) throws Exception {
    if (snapshot.optInt("version") != 1 || !mac.equals(snapshot.optString("address")))
      throw new Exception("Invalid health cache identity");
    // A single encrypted commit includes data and batch checkpoints. Never erase on read failure.
    if (!preferences.edit().putString("health_" + mac, encrypt(snapshot)).commit())
      throw new Exception("Health storage failed; sync checkpoint was not advanced");
  }

  void rememberConnection(String mac, String password, String name) throws Exception {
    JSONObject data;
    try {
      data = record(mac);
    } catch (Exception invalid) {
      data = new JSONObject();
    }
    data.put("password", password);
    if (name != null && !name.trim().isEmpty()) data.put("advertisedName", name);
    String encrypted = encrypt(data);
    if (!preferences
        .edit()
        .putString("address", mac)
        .putBoolean("autoReconnect", true)
        .putString("device_" + mac, encrypted)
        .commit()) throw new Exception("Storage failed");
  }

  String password() throws Exception {
    String mac = address();
    if (mac == null) throw new Exception("No saved band");
    return record(mac).getString("password");
  }

  WritableMap publicState(boolean connected, String currentMac) throws Exception {
    String mac = connected && currentMac != null ? currentMac : address();
    if (mac == null) return null;
    JSONObject data = record(mac);
    WritableMap result = Arguments.createMap();
    result.putString("address", mac);
    result.putString("name", data.optString("advertisedName", ""));
    result.putBoolean("autoReconnect", autoReconnect());
    result.putBoolean("connected", connected && mac.equals(currentMac));
    JSONObject settings = data.optJSONObject("settings");
    result.putMap(
        "settings",
        Arguments.makeNativeMap(objectMap(settings == null ? new JSONObject() : settings)));
    return result;
  }

  String getLastSyncedTimestamp(String mac) throws Exception {
    if (mac == null || mac.isEmpty()) return null;
    JSONObject data = record(mac);
    String ts = data.optString("lastSyncedTimestamp", "");
    return ts.isEmpty() ? null : ts;
  }

  void setLastSyncedTimestamp(String mac, String isoTimestamp) throws Exception {
    if (mac == null || mac.isEmpty()) throw new Exception("Missing band address");
    JSONObject data;
    try { data = record(mac); } catch (Exception ignored) { data = new JSONObject(); }
    if (isoTimestamp == null || isoTimestamp.isEmpty()) data.remove("lastSyncedTimestamp");
    else data.put("lastSyncedTimestamp", isoTimestamp);
    write(mac, data);
  }

  void capabilities(String mac, WritableMap capabilities) throws Exception {
    if (mac == null) return;
    JSONObject data = record(mac), settings = data.optJSONObject("settings");
    if (settings == null) settings = new JSONObject();
    settings.put("capabilities", new JSONObject(capabilities.toHashMap()));
    data.put("settings", settings);
    write(mac, data);
  }

  void confirmed(String mac, String action, ReadableMap options, Object result) throws Exception {
    if (mac == null) return;
    String section = null, override = null;
    switch (action) {
      case "readAuto":
        section = "monitoring";
        override = "setAuto";
        break;
      case "readCustomAuto":
      case "setCustomAuto":
        section = "customAuto";
        break;
      case "readSpo2Auto":
      case "setSpo2Auto":
        section = "spo2Auto";
        break;
      case "readReminders":
        section = "reminders";
        override = "setReminder";
        break;
      case "readHeartAlert":
        section = "heartAlert";
        override = "setHeartAlert";
        break;
      case "readWomen":
        section = "cycle";
        override = "setWomen";
        break;
      case "readContacts":
      case "addContact":
      case "deleteContact":
        section = "contacts";
        override = "setSOSContact";
        break;
      case "profile":
      case "setAuto":
      case "setReminder":
      case "setHeartAlert":
      case "setWomen":
      case "safety":
      case "setSOSContact":
      case "measure":
      case "renameBand":
        break;
      default:
        return;
    }
    JSONObject data = record(mac), settings = data.optJSONObject("settings");
    if (settings == null) settings = new JSONObject();
    JSONObject writes = settings.optJSONObject("writes");
    if (writes == null) writes = new JSONObject();
    if (section != null) {
      if (result instanceof ReadableArray)
        settings.put(section, new JSONArray(((ReadableArray) result).toArrayList()));
      else if (result instanceof ReadableMap) {
        JSONObject incoming = new JSONObject(((ReadableMap) result).toHashMap());
        if (section.equals("customAuto")) {
          JSONObject merged = settings.optJSONObject(section);
          if (merged == null) merged = new JSONObject();
          Iterator<String> keys = incoming.keys();
          while (keys.hasNext()) {
            String key = keys.next();
            JSONObject entry = incoming.optJSONObject(key);
            if (entry != null) merged.put(key, mergeAutoEntry(merged.optJSONObject(key), entry));
          }
          settings.put(section, merged);
        } else if (section.equals("spo2Auto")) {
          settings.put(section, mergeAutoEntry(settings.optJSONObject(section), incoming));
        } else settings.put(section, incoming);
      } else return;
      writes.remove(override);
    } else if (action.equals("measure")
        && options != null
        && options.hasKey("kind")
        && result instanceof ReadableMap) {
      JSONObject readings = settings.optJSONObject("readings");
      if (readings == null) readings = new JSONObject();
      readings.put(options.getString("kind"), new JSONObject(((ReadableMap) result).toHashMap()));
      settings.put("readings", readings);
    } else if (action.equals("renameBand") && result instanceof ReadableMap) {
      String newName = ((ReadableMap) result).getString("bandName");
      settings.put("bandName", newName);
      if (newName != null && !newName.trim().isEmpty()) {
        data.put("advertisedName", newName.trim());
      }
    } else if (action.equals("profile")) {
      settings.put("profile", new JSONObject(options.toHashMap()));
    } else {
      JSONObject value = new JSONObject(options.toHashMap());
      if (action.equals("setAuto")
          || action.equals("setReminder")
          || action.equals("setSOSContact")) {
        JSONObject entries = writes.optJSONObject(action);
        if (entries == null) entries = new JSONObject();
        String id =
            action.equals("setSOSContact")
                ? String.valueOf(options.getInt("id"))
                : options.getString("kind");
        entries.put(id, value);
        writes.put(action, entries);
      } else writes.put(action, value);
    }
    settings.put("writes", writes);
    data.put("settings", settings);
    write(mac, data);
  }

  private static JSONObject mergeAutoEntry(JSONObject previous, JSONObject incoming)
      throws JSONException {
    if (!incoming.optBoolean("known", true) || !incoming.has("supported"))
      return previous == null ? incoming : previous;
    if (previous != null && previous.optBoolean("supported") && !incoming.optBoolean("supported")) {
      previous.put("available", false);
      return previous;
    }
    JSONObject merged = previous == null ? new JSONObject() : new JSONObject(previous.toString());
    Iterator<String> keys = incoming.keys();
    while (keys.hasNext()) {
      String key = keys.next();
      merged.put(key, incoming.get(key));
    }
    merged.put(
        "available", incoming.optBoolean("supported") && incoming.optBoolean("available", true));
    return merged;
  }

  private static Map<String, Object> objectMap(JSONObject object) throws JSONException {
    Map<String, Object> map = new HashMap<>();
    Iterator<String> keys = object.keys();
    while (keys.hasNext()) {
      String key = keys.next();
      map.put(key, jsonValue(object.get(key)));
    }
    return map;
  }

  private static Object jsonValue(Object value) throws JSONException {
    if (value == JSONObject.NULL) return null;
    if (value instanceof JSONObject) return objectMap((JSONObject) value);
    if (value instanceof JSONArray) {
      List<Object> list = new ArrayList<>();
      JSONArray array = (JSONArray) value;
      for (int i = 0; i < array.length(); i++) list.add(jsonValue(array.get(i)));
      return list;
    }
    return value;
  }
}
