package com.pulseband;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import org.json.JSONObject;

/** Immutable encrypted snapshots; capture checkpoint and queue commit are atomic. */
final class RawUploadQueue extends SQLiteOpenHelper {
  private final BandPreferences vault;
  RawUploadQueue(Context context, BandPreferences vault) {
    super(context, "raw_upload_queue.db", null, 1);
    this.vault = vault;
  }
  @Override public void onCreate(SQLiteDatabase db) {
    db.execSQL("CREATE TABLE uploads(id INTEGER PRIMARY KEY AUTOINCREMENT,owner TEXT NOT NULL,device TEXT NOT NULL,payload TEXT NOT NULL)");
    db.execSQL("CREATE INDEX upload_owner ON uploads(owner,id)");
    db.execSQL("CREATE TABLE captured(owner TEXT NOT NULL,device TEXT NOT NULL,at TEXT NOT NULL,PRIMARY KEY(owner,device))");
  }
  @Override public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) { }
  private static String owner(String value) throws Exception {
    if (value == null || value.isEmpty()) throw new IllegalArgumentException("Upload owner is required.");
    byte[] digest = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
    StringBuilder out = new StringBuilder();
    for (byte b : digest) out.append(String.format(java.util.Locale.US, "%02x", b & 255));
    return out.toString();
  }
  int enqueue(String identity, String json) throws Exception {
    JSONObject body = new JSONObject(json);
    String scope = owner(identity), device = body.getString("deviceId").toUpperCase(java.util.Locale.US);
    String at = body.getString("syncTimestamp");
    if (!android.bluetooth.BluetoothAdapter.checkBluetoothAddress(device) || !at.matches("\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z"))
      throw new IllegalArgumentException("Invalid saved upload identity or time.");
    for (String stream : new String[]{"originBlocks", "sleepIntervals", "gpsWorkouts", "ecgSpotChecks"}) body.getJSONArray(stream);
    String encrypted = vault.encrypt(body);
    SQLiteDatabase db = getWritableDatabase();
    db.beginTransaction();
    try {
      try (Cursor captured = db.rawQuery("SELECT at FROM captured WHERE owner=? AND device=?", new String[]{scope, device})) {
        if (captured.moveToFirst() && captured.getString(0).compareTo(at) >= 0) {
          // Also honors the discard cutoff if an older capture finishes late.
          db.setTransactionSuccessful();
          return pending(identity);
        }
      }
      try (Cursor size = db.rawQuery("SELECT COUNT(*),COALESCE(SUM(length(payload)),0) FROM uploads", null)) {
        size.moveToFirst();
        if (size.getInt(0) >= 64 || size.getLong(1) + encrypted.length() > 32L * 1024 * 1024)
          throw new IllegalStateException("Saved upload queue is full. Connect to the internet and retry uploads.");
      }
      ContentValues row = new ContentValues();
      row.put("owner", scope); row.put("device", device); row.put("payload", encrypted);
      db.insertOrThrow("uploads", null, row);
      db.execSQL("INSERT OR IGNORE INTO captured(owner,device,at) VALUES(?,?,?)", new Object[]{scope, device, at});
      db.execSQL("UPDATE captured SET at=? WHERE owner=? AND device=? AND at<?", new Object[]{at, scope, device, at});
      db.setTransactionSuccessful();
    } finally { db.endTransaction(); }
    return pending(identity);
  }
  int pending(String identity) throws Exception {
    try (Cursor rows = getReadableDatabase().rawQuery("SELECT COUNT(*) FROM uploads WHERE owner=?", new String[]{owner(identity)})) {
      rows.moveToFirst(); return rows.getInt(0);
    }
  }
  String peek(String identity) throws Exception {
    try (Cursor rows = getReadableDatabase().rawQuery("SELECT id,payload FROM uploads WHERE owner=? ORDER BY id LIMIT 1", new String[]{owner(identity)})) {
      if (!rows.moveToFirst()) return null;
      return new JSONObject().put("id", rows.getLong(0)).put("payload", vault.decrypt(rows.getString(1))).toString();
    }
  }
  void acknowledge(String identity, double id) throws Exception {
    if (!Double.isFinite(id) || id < 1 || id != Math.floor(id)) throw new IllegalArgumentException("Invalid upload acknowledgement.");
    getWritableDatabase().delete("uploads", "owner=? AND id=?", new String[]{owner(identity), Long.toString((long) id)});
  }
  String capturedAt(String identity, String device) throws Exception {
    try (Cursor rows = getReadableDatabase().rawQuery("SELECT at FROM captured WHERE owner=? AND device=?", new String[]{owner(identity), device.toUpperCase(java.util.Locale.US)})) {
      return rows.moveToFirst() ? rows.getString(0) : null;
    }
  }
  void discard(String identity, String device) throws Exception {
    SQLiteDatabase db = getWritableDatabase();
    String[] args = {owner(identity), device.toUpperCase(java.util.Locale.US)};
    db.beginTransaction();
    try {
      db.delete("uploads", "owner=? AND device=?", args);
      db.execSQL("INSERT OR REPLACE INTO captured(owner,device,at) VALUES(?,?,?)", new Object[]{args[0], args[1], RecordedTime.iso(System.currentTimeMillis())});
      db.setTransactionSuccessful();
    } finally { db.endTransaction(); }
  }
}
