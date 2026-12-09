package com.pulseband;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.os.Build;
import android.os.SystemClock;
import android.view.Choreographer;
import android.view.View;
import com.facebook.react.bridge.ReadableArray;
import com.facebook.react.bridge.ReadableMap;

/** Vsync-paced, bounded, real-sample-only ECG preview. No work on the JS frame loop. */
final class EcgWaveformView extends View implements Choreographer.FrameCallback {
  private static final int CAPACITY = 4096;
  private final float[] values = new float[CAPACITY];
  private final double[] times = new double[CAPACITY];
  private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
  private final Path path = new Path(), grid = new Path();
  private final float density;
  private int head, size, sampleEnd, session = -1;
  int signalColor = 0xffff829b, gridColor = 0xff2b303b;
  private boolean live, playing, queued;
  private long receivedAt;
  private double endTime, lastTime;
  private float center, span = 1, targetCenter, targetSpan = 1;
  private long lastDraw;

  EcgWaveformView(Context context) {
    super(context);
    density = getResources().getDisplayMetrics().density;
    setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
  }

  private static double number(ReadableMap map, String key, double fallback) {
    return map.hasKey(key) && !map.isNull(key) ? map.getDouble(key) : fallback;
  }

  void setFrame(ReadableMap frame) {
    if (frame == null) return;
    ReadableArray incoming = frame.hasKey("samples") ? frame.getArray("samples") : null;
    int nextSession = (int) number(frame, "sessionId", 0);
    boolean nextLive = frame.hasKey("live") && frame.getBoolean("live");
    int nextEnd = (int) number(frame, "sampleEnd", incoming == null ? 0 : incoming.size());
    boolean reset = nextSession != session || nextEnd < sampleEnd || nextLive != live;
    if (reset) {
      head = size = sampleEnd = 0;
      endTime = lastTime = 0;
    }
    session = nextSession;
    live = nextLive;
    if (incoming == null || incoming.size() == 0) {
      invalidate();
      schedule();
      return;
    }
    int delta = nextEnd - sampleEnd;
    boolean wasEmpty = size == 0;
    // Status callbacks repeat the same snapshot: never replay it as new data.
    if (live && delta <= 0) return;
    double nextTime = Math.max(endTime, number(frame, "durationSeconds", 0));
    int count = live ? Math.min(delta, incoming.size()) : incoming.size();
    double rate = Math.max(1, number(frame, "drawFrequency", number(frame, "sampleRate", 125)));
    double startTime = reset || size == 0 ? Math.max(0, nextTime - count / rate) : endTime;
    boolean dropped = live && delta > incoming.size();
    if (dropped) startTime = Math.max(startTime, nextTime - count / rate);
    if (!live) startTime = 0;
    if (dropped) append(Float.NaN, startTime);
    for (int i = 0; i < count; i++) {
      int index = incoming.size() - count + i;
      float value = incoming.isNull(index) ? Float.NaN : (float) incoming.getDouble(index);
      append(value, startTime + (nextTime - startTime) * (i + 1.0) / Math.max(1, count));
    }
    sampleEnd = nextEnd;
    endTime = nextTime;
    receivedAt = SystemClock.elapsedRealtimeNanos();
    // Scale only when packets arrive, retaining headroom. No per-frame allocations.
    float min = Float.POSITIVE_INFINITY, max = Float.NEGATIVE_INFINITY;
    for (int i = 0; i < size; i++) {
      int index = (head + i) % CAPACITY;
      if ((live && times[index] < endTime - 6) || Float.isNaN(values[index])) continue;
      min = Math.min(min, values[index]);
      max = Math.max(max, values[index]);
    }
    if (min <= max) {
      targetCenter = (min + max) / 2;
      targetSpan = Math.max(1, max - min);
      if (reset || wasEmpty || !playing) {
        center = targetCenter;
        span = targetSpan;
      }
    }
    invalidate();
    schedule();
  }

  private void append(float value, double time) {
    if (size == CAPACITY) {
      head = (head + 1) % CAPACITY;
      size--;
    }
    int index = (head + size++) % CAPACITY;
    values[index] = value;
    times[index] = time;
  }

  void setPlaying(boolean enabled) {
    playing = enabled;
    if (Build.VERSION.SDK_INT >= 35)
      setRequestedFrameRate(
          enabled
              ? REQUESTED_FRAME_RATE_CATEGORY_HIGH
              : REQUESTED_FRAME_RATE_CATEGORY_NO_PREFERENCE);
    if (!enabled) {
      Choreographer.getInstance().removeFrameCallback(this);
      queued = false;
    }
    invalidate();
    schedule();
  }

  private void schedule() {
    if (!queued
        && playing
        && live
        && size > 1
        && isAttachedToWindow()
        && getWindowVisibility() == VISIBLE
        && isShown()
        && SystemClock.elapsedRealtimeNanos() - receivedAt < 750_000_000L) {
      queued = true;
      Choreographer.getInstance().postFrameCallback(this);
    }
  }

  @Override
  public void doFrame(long nanos) {
    queued = false;
    invalidate();
    schedule();
  }

  @Override
  protected void onAttachedToWindow() {
    super.onAttachedToWindow();
    schedule();
  }

  @Override
  protected void onDetachedFromWindow() {
    Choreographer.getInstance().removeFrameCallback(this);
    queued = false;
    super.onDetachedFromWindow();
  }

  @Override
  protected void onWindowVisibilityChanged(int visibility) {
    super.onWindowVisibilityChanged(visibility);
    if (visibility == VISIBLE) schedule();
    else {
      Choreographer.getInstance().removeFrameCallback(this);
      queued = false;
    }
  }

  @Override
  protected void onSizeChanged(int w, int h, int oldW, int oldH) {
    grid.rewind();
    float step = 14 * density;
    for (float x = 0; x <= w; x += step) {
      grid.moveTo(x, 0);
      grid.lineTo(x, h);
    }
    for (float y = 0; y <= h; y += step) {
      grid.moveTo(0, y);
      grid.lineTo(w, y);
    }
  }

  @Override
  protected void onDraw(Canvas canvas) {
    super.onDraw(canvas);
    paint.setStyle(Paint.Style.STROKE);
    paint.setColor(gridColor);
    paint.setAlpha(100);
    paint.setStrokeWidth(.5f * density);
    canvas.drawPath(grid, paint);
    if (size < 2) return;
    long now = SystemClock.elapsedRealtimeNanos();
    double dt = Math.min(.1, Math.max(0, (now - lastDraw) / 1e9));
    lastDraw = now;
    float blend = playing ? (float) (1 - Math.exp(-dt / .18)) : 1;
    center += (targetCenter - center) * blend;
    span += (targetSpan - span) * blend;
    double drift =
        playing && live
            ? Math.min(.25, Math.max(0, (SystemClock.elapsedRealtimeNanos() - receivedAt) / 1e9))
            : 0;
    // A small playout buffer absorbs BLE packet bursts. Stop advancing if data stalls.
    double right = endTime + drift - (playing && live ? .12 : 0);
    right = Math.max(lastTime, right);
    lastTime = right;
    double window = live ? 6 : Math.max(.1, endTime);
    float width = getWidth(), height = getHeight();
    float inset = 14 * density, usable = Math.max(1, height - 2 * inset);
    path.rewind();
    boolean pen = false;
    float lastX = -1, lastY = -1;
    for (int i = 0; i < size; i++) {
      int index = (head + i) % CAPACITY;
      if (Float.isNaN(values[index])) {
        pen = false;
        continue;
      }
      if (times[index] < right - window) continue;
      float x = (float) ((times[index] - right + window) / window * width);
      float y = height / 2 - (values[index] - center) / span * usable * .7f;
      if (pen) path.lineTo(x, y);
      else {
        path.moveTo(x, y);
        pen = true;
      }
      lastX = x;
      lastY = y;
      if (times[index] > right) break;
    }
    canvas.save();
    canvas.clipRect(0, 0, width, height);
    paint.setColor(signalColor);
    paint.setAlpha(255);
    paint.setStrokeWidth(1.65f * density);
    paint.setStrokeJoin(Paint.Join.ROUND);
    paint.setStrokeCap(Paint.Cap.ROUND);
    canvas.drawPath(path, paint);
    if (live && lastX >= 0 && lastX <= width && pen) {
      paint.setStyle(Paint.Style.FILL);
      canvas.drawCircle(lastX, lastY, 2.4f * density, paint);
    }
    canvas.restore();
  }
}
