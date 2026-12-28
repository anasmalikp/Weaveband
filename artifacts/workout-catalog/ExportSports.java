import com.veepoo.protocol.model.enums.ESportType;
public class ExportSports {
  public static void main(String[] args) {
    System.out.print("[");
    boolean comma = false;
    for (ESportType sport : ESportType.values()) {
      if (sport == ESportType.NONE) continue;
      if (comma) System.out.print(",");
      System.out.print("{\"key\":\"" + sport.name() + "\",\"id\":" + sport.getValue() + "}");
      comma = true;
    }
    System.out.println("]");
  }
}
