package com.pulseband;

import java.nio.charset.StandardCharsets;

/** Confirmed nickname, then the current advertisement, then Android's cached Bluetooth name. */
final class BandScanName {
  static String resolve(String saved, byte[] advertisement, String cached) {
    if (saved != null && !saved.trim().isEmpty()) return saved;
    String shortened = "";
    if (advertisement != null) {
      for (int offset = 0; offset < advertisement.length;) {
        int length = advertisement[offset] & 255;
        if (length == 0 || offset + length >= advertisement.length) break;
        int type = advertisement[offset + 1] & 255;
        if ((type == 8 || type == 9) && length > 1) {
          String name = new String(advertisement, offset + 2, length - 1, StandardCharsets.UTF_8).replace("\u0000", "").trim();
          if (!name.isEmpty()) { if (type == 9) return name; shortened = name; }
        }
        offset += length + 1;
      }
    }
    if (!shortened.isEmpty()) return shortened;
    return cached != null && !cached.trim().isEmpty() ? cached : "Band";
  }
}
