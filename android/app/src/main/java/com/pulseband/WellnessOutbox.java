package com.pulseband;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Durable account-scoped queue. Payloads are AES-GCM encrypted; acknowledgements use content
 * hashes.
 */
final class WellnessOutbox extends SQLiteOpenHelper {
  private final BandPreferences vault;
  private static final String[] STREAMS = {
    "hrLogs",
    "hrvLogs",
    "sleepSessions",
    "stepLogs",
    "tempLogs",
    "ecgRecordings",
    "bpLogs",
    "spo2Logs"
  };

  WellnessOutbox(Context context, BandPreferences vault) {
    super(context, "wellness_outbox_v1.db", null, 1);
    this.vault = vault;
  }

  @Override
  public void onCreate(SQLiteDatabase db) {
    db.execSQL(
        "CREATE TABLE manifests(owner TEXT NOT NULL,device TEXT NOT NULL,hash TEXT NOT NULL,payload"
            + " TEXT NOT NULL,acked INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(owner,device,hash))");
    db.execSQL(
        "CREATE TABLE packets(owner TEXT NOT NULL,device TEXT NOT NULL,stream TEXT NOT NULL,at TEXT"
            + " NOT NULL,hash TEXT NOT NULL,manifest TEXT NOT NULL,payload TEXT,state INTEGER NOT"
            + " NULL DEFAULT 0,PRIMARY KEY(owner,device,stream,at))");
    db.execSQL("CREATE INDEX pending_packets ON packets(owner,state,at)");
    db.execSQL(
        "CREATE TABLE deleted_before(owner TEXT NOT NULL,device TEXT NOT NULL,at TEXT NOT"
            + " NULL,PRIMARY KEY(owner,device))");
  }

  @Override
  public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
    throw new IllegalStateException(
        "An explicit outbox migration is required; pending health data cannot be erased");
  }

  private static String hash(String value) throws Exception {
    byte[] bytes =
        MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
    StringBuilder result = new StringBuilder();
    for (byte part : bytes) result.append(String.format(java.util.Locale.US, "%02x", part & 255));
    return result.toString();
  }

  int enqueue(String identity, String json) throws Exception {
    String owner = hash(identity);
    JSONObject body = new JSONObject(json), manifest = body.getJSONObject("deviceCapabilities");
    String device = manifest.getString("deviceId");
    JSONObject stable = new JSONObject(manifest.toString());
    stable.remove("reportedAtUtc");
    String manifestHash = hash(stable.toString());
    SQLiteDatabase db = getWritableDatabase();
    db.beginTransaction();
    try {
      String cutoff = null;
      try (Cursor cursor =
          db.rawQuery(
              "SELECT at FROM deleted_before WHERE owner=? AND device=?",
              new String[] {owner, device})) {
        if (cursor.moveToFirst()) cutoff = cursor.getString(0);
      }
      db.execSQL(
          "INSERT OR IGNORE INTO manifests(owner,device,hash,payload) VALUES(?,?,?,?)",
          new Object[] {owner, device, manifestHash, vault.encrypt(manifest)});
      for (String stream : STREAMS) {
        JSONArray rows = body.optJSONArray(stream);
        if (rows == null) continue;
        for (int index = 0; index < rows.length(); index++) {
          JSONObject row = rows.getJSONObject(index);
          String at = row.getString("recordedAtUtc");
          if (cutoff != null && at.compareTo(cutoff) <= 0) continue;
          JSONObject semantic = new JSONObject(row.toString());
          semantic.remove("capturedAtUtc");
          String digest = hash(semantic.toString());
          try (Cursor cursor =
              db.rawQuery(
                  "SELECT hash,manifest FROM packets WHERE owner=? AND device=? AND stream=? AND"
                      + " at=?",
                  new String[] {owner, device, stream, at})) {
            if (cursor.moveToFirst()
                && digest.equals(cursor.getString(0))
                && manifestHash.equals(cursor.getString(1))) continue;
          }
          ContentValues values = new ContentValues();
          values.put("owner", owner);
          values.put("device", device);
          values.put("stream", stream);
          values.put("at", at);
          values.put("hash", digest);
          values.put("manifest", manifestHash);
          values.put("payload", vault.encrypt(row));
          values.put("state", 0);
          if (db.insertWithOnConflict("packets", null, values, SQLiteDatabase.CONFLICT_REPLACE) < 0)
            throw new android.database.SQLException("Could not persist pending biometrics");
        }
      }
      db.setTransactionSuccessful();
    } finally {
      db.endTransaction();
    }
    return pending(identity);
  }

  int pending(String identity) throws Exception {
    String owner = hash(identity);
    try (Cursor cursor =
        getReadableDatabase()
            .rawQuery(
                "SELECT (SELECT count(*) FROM packets WHERE owner=? AND state=0)+(SELECT count(*)"
                    + " FROM manifests WHERE owner=? AND acked=0)",
                new String[] {owner, owner})) {
      cursor.moveToFirst();
      return cursor.getInt(0);
    }
  }

  void discard(String identity, String device) throws Exception {
    String owner = hash(identity);
    SQLiteDatabase db = getWritableDatabase();
    db.beginTransaction();
    try {
      db.delete("packets", "owner=? AND device=?", new String[] {owner, device});
      db.delete("manifests", "owner=? AND device=?", new String[] {owner, device});
      db.execSQL(
          "INSERT OR REPLACE INTO deleted_before(owner,device,at) VALUES(?,?,?)",
          new Object[] {owner, device, RecordedTime.iso(System.currentTimeMillis())});
      db.setTransactionSuccessful();
    } finally {
      db.endTransaction();
    }
  }

  String peek(String identity) throws Exception {
    String owner = hash(identity), device = null, manifestHash = null;
    SQLiteDatabase db = getReadableDatabase();
    try (Cursor cursor =
        db.rawQuery(
            "SELECT device,manifest FROM packets WHERE owner=? AND state=0 ORDER BY at LIMIT 1",
            new String[] {owner})) {
      if (cursor.moveToFirst()) {
        device = cursor.getString(0);
        manifestHash = cursor.getString(1);
      }
    }
    if (device == null)
      try (Cursor cursor =
          db.rawQuery(
              "SELECT device,hash FROM manifests WHERE owner=? AND acked=0 LIMIT 1",
              new String[] {owner})) {
        if (cursor.moveToFirst()) {
          device = cursor.getString(0);
          manifestHash = cursor.getString(1);
        }
      }
    if (device == null) return null;
    JSONObject manifest;
    try (Cursor cursor =
        db.rawQuery(
            "SELECT payload FROM manifests WHERE owner=? AND device=? AND hash=?",
            new String[] {owner, device, manifestHash})) {
      if (!cursor.moveToFirst()) throw new IllegalStateException("Missing queued device manifest");
      manifest = vault.decrypt(cursor.getString(0));
    }
    JSONObject body = new JSONObject();
    body.put("version", 1);
    body.put("deviceCapabilities", manifest);
    JSONArray tokens = new JSONArray();
    int bytes = 0;
    try (Cursor cursor =
        db.rawQuery(
            "SELECT stream,at,hash,payload FROM packets WHERE owner=? AND device=? AND manifest=?"
                + " AND state=0 ORDER BY at LIMIT 100",
            new String[] {owner, device, manifestHash})) {
      while (cursor.moveToNext()) {
        JSONObject row = vault.decrypt(cursor.getString(3));
        int size = row.toString().length();
        if (bytes + size > 2000000 && tokens.length() > 0) break;
        bytes += size;
        String stream = cursor.getString(0);
        JSONArray rows = body.optJSONArray(stream);
        if (rows == null) {
          rows = new JSONArray();
          body.put(stream, rows);
        }
        rows.put(row);
        JSONObject token = new JSONObject();
        token.put("stream", stream);
        token.put("at", cursor.getString(1));
        token.put("hash", cursor.getString(2));
        tokens.put(token);
      }
    }
    JSONObject envelope = new JSONObject();
    envelope.put("deviceId", device);
    envelope.put("manifestHash", manifestHash);
    envelope.put("tokens", tokens);
    envelope.put("body", body);
    envelope.put("pending", pending(identity));
    return envelope.toString();
  }

  void acknowledge(String identity, String json) throws Exception {
    String owner = hash(identity);
    JSONObject envelope = new JSONObject(json);
    String device = envelope.getString("deviceId");
    SQLiteDatabase db = getWritableDatabase();
    db.beginTransaction();
    try {
      JSONArray tokens = envelope.getJSONArray("tokens");
      for (int index = 0; index < tokens.length(); index++) {
        JSONObject token = tokens.getJSONObject(index);
        db.execSQL(
            "UPDATE packets SET state=1,payload=NULL WHERE owner=? AND device=? AND stream=? AND"
                + " at=? AND hash=?",
            new Object[] {
              owner,
              device,
              token.getString("stream"),
              token.getString("at"),
              token.getString("hash")
            });
      }
      db.execSQL(
          "UPDATE manifests SET acked=1 WHERE owner=? AND device=? AND hash=?",
          new Object[] {owner, device, envelope.getString("manifestHash")});
      db.setTransactionSuccessful();
    } finally {
      db.endTransaction();
    }
  }
}
