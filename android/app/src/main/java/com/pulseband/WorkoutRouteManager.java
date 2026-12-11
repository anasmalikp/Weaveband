package com.pulseband;

import android.content.Context;
import android.graphics.*;
import android.view.View;
import com.facebook.react.bridge.*;
import com.facebook.react.uimanager.*;
import com.facebook.react.uimanager.annotations.ReactProp;
import java.util.*;

/** Static local route drawing: no network, location requests, or animation loop. */
public final class WorkoutRouteManager extends SimpleViewManager<WorkoutRouteManager.RouteView> {
  @Override public String getName() { return "BandWorkoutRoute"; }
  @Override protected RouteView createViewInstance(ThemedReactContext context) { return new RouteView(context); }
  @ReactProp(name="lineColor", customType="Color") public void lineColor(RouteView view, Integer color) { view.lineColor = color == null ? 0xff82adff : color; view.invalidate(); }
  @ReactProp(name="gridColor", customType="Color") public void gridColor(RouteView view, Integer color) { view.gridColor = color == null ? 0xff2b303b : color; view.invalidate(); }
  @ReactProp(name="points") public void points(RouteView view, ReadableArray values) {
    view.points.clear();
    double previous = Double.NaN;
    if (values != null) for (int i = 0; i < Math.min(values.size(), 10000); i++) {
      ReadableMap point = values.getMap(i);
      if (point == null || !point.hasKey("latitude") || !point.hasKey("longitude")) continue;
      double lat = point.getDouble("latitude"), lng = point.getDouble("longitude");
      if (!Double.isFinite(lat) || !Double.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
      if (Double.isFinite(previous)) { while (lng - previous > 180) lng -= 360; while (lng - previous < -180) lng += 360; }
      previous = lng;
      view.points.add(new double[] {lng, lat, point.hasKey("breakBefore") && point.getBoolean("breakBefore") ? 1 : 0});
    }
    view.invalidate();
  }
  static final class RouteView extends View {
    final List<double[]> points = new ArrayList<>();
    final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    int lineColor = 0xff82adff, gridColor = 0xff2b303b;
    RouteView(Context context) { super(context); }
    @Override protected void onDraw(Canvas canvas) {
      super.onDraw(canvas);
      float padding = 18 * getResources().getDisplayMetrics().density;
      paint.setColor(gridColor); paint.setStrokeWidth(1);
      for (int i=1; i<4; i++) { canvas.drawLine(getWidth()*i/4f, 0, getWidth()*i/4f, getHeight(), paint); canvas.drawLine(0, getHeight()*i/4f, getWidth(), getHeight()*i/4f, paint); }
      if (points.isEmpty()) return;
      double minX=Double.MAX_VALUE, maxX=-Double.MAX_VALUE, minY=Double.MAX_VALUE, maxY=-Double.MAX_VALUE;
      double cosine = Math.max(0.01, Math.cos(Math.toRadians(points.get(0)[1])));
      for (double[] point : points) { minX=Math.min(minX,point[0]*cosine); maxX=Math.max(maxX,point[0]*cosine); minY=Math.min(minY,point[1]); maxY=Math.max(maxY,point[1]); }
      double width=Math.max(1e-6,maxX-minX), height=Math.max(1e-6,maxY-minY);
      double scale=Math.max(0,Math.min((getWidth()-2*padding)/width,(getHeight()-2*padding)/height));
      double cx=(minX+maxX)/2, cy=(minY+maxY)/2;
      Path path = new Path();
      for(int i=0;i<points.size();i++) {
        double[] point=points.get(i); float x=(float)(getWidth()/2d+(point[0]*cosine-cx)*scale), y=(float)(getHeight()/2d-(point[1]-cy)*scale);
        if(i==0 || point[2]==1) path.moveTo(x,y); else path.lineTo(x,y);
      }
      paint.setColor(lineColor); paint.setStyle(Paint.Style.STROKE); paint.setStrokeWidth(3*getResources().getDisplayMetrics().density); paint.setStrokeCap(Paint.Cap.ROUND); paint.setStrokeJoin(Paint.Join.ROUND); canvas.drawPath(path,paint);
      paint.setStyle(Paint.Style.FILL);
      for (int i : new int[] {0,points.size()-1}) { double[] point=points.get(i); canvas.drawCircle((float)(getWidth()/2d+(point[0]*cosine-cx)*scale),(float)(getHeight()/2d-(point[1]-cy)*scale),5*getResources().getDisplayMetrics().density,paint); }
    }
  }
}
