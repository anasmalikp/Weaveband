package com.pulseband;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.view.View;
import com.facebook.react.uimanager.SimpleViewManager;
import com.facebook.react.uimanager.ThemedReactContext;
import com.facebook.react.uimanager.annotations.ReactProp;

/** Static goal arcs: one view and two draw calls, with no frame callbacks or timers. */
public final class ProgressRingManager extends SimpleViewManager<ProgressRingManager.RingView> {
  @Override
  public String getName() {
    return "BandProgressRing";
  }

  @Override
  protected RingView createViewInstance(ThemedReactContext context) {
    return new RingView(context);
  }

  @ReactProp(name = "progress")
  public void progress(RingView view, float progress) {
    view.progress = Float.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
    view.invalidate();
  }

  @ReactProp(name = "ringColor", customType = "Color")
  public void ringColor(RingView view, Integer color) {
    view.ringColor = color == null ? 0xff82adff : color;
    view.invalidate();
  }

  @ReactProp(name = "trackColor", customType = "Color")
  public void trackColor(RingView view, Integer color) {
    view.trackColor = color == null ? 0x2082adff : color;
    view.invalidate();
  }

  static final class RingView extends View {
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF bounds = new RectF();
    private float progress;
    private int ringColor = 0xff82adff, trackColor = 0x2082adff;

    RingView(Context context) {
      super(context);
      setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    @Override
    protected void onSizeChanged(int w, int h, int oldW, int oldH) {
      float diameter = Math.min(w, h), stroke = diameter * 10 / 104;
      paint.setStrokeWidth(stroke);
      paint.setStyle(Paint.Style.STROKE);
      paint.setStrokeCap(Paint.Cap.ROUND);
      float left = (w - diameter) / 2, top = (h - diameter) / 2;
      bounds.set(
          left + stroke / 2,
          top + stroke / 2,
          left + diameter - stroke / 2,
          top + diameter - stroke / 2);
    }

    @Override
    protected void onDraw(Canvas canvas) {
      super.onDraw(canvas);
      paint.setColor(trackColor);
      canvas.drawOval(bounds, paint);
      paint.setColor(ringColor);
      if (progress >= 1) canvas.drawOval(bounds, paint);
      else if (progress > 0) canvas.drawArc(bounds, -90, progress * 360, false, paint);
    }
  }
}
