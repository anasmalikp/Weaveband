package com.pulseband;

import java.nio.charset.StandardCharsets;

public final class BandScanNameTest {
  private static byte[] advertisement(String value) {
    byte[] text = value.getBytes(StandardCharsets.UTF_8), packet = new byte[text.length + 2];
    packet[0] = (byte) (text.length + 1); packet[1] = 9;
    System.arraycopy(text, 0, packet, 2, text.length);
    return packet;
  }
  public static void main(String[] args) {
    assert BandScanName.resolve("anas's vanta", advertisement("Band"), "Band").equals("anas's vanta");
    assert BandScanName.resolve("", advertisement("anas's vanta"), "Band").equals("anas's vanta");
    assert BandScanName.resolve(null, advertisement("Anas’s band"), null).equals("Anas’s band");
    assert BandScanName.resolve(null, new byte[] {50, 9, 65}, "Saved Bluetooth name").equals("Saved Bluetooth name");
    assert BandScanName.resolve(null, new byte[] {0}, null).equals("Band");
    System.out.println("Band scan names passed: configured nicknames, fresh advertisements, Unicode, malformed data and fallback.");
  }
}
