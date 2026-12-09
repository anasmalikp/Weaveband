package com.pulseband;

import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.uimanager.SimpleViewManager;
import com.facebook.react.uimanager.ThemedReactContext;
import com.facebook.react.uimanager.annotations.ReactProp;

/** One canvas instead of hundreds of React views for each incoming signal packet. */
public final class EcgWaveformManager extends SimpleViewManager<EcgWaveformView> {
  @Override
  public String getName() {
    return "BandEcgWaveform";
  }

  @Override
  protected EcgWaveformView createViewInstance(ThemedReactContext context) {
    return new EcgWaveformView(context);
  }

  @ReactProp(name = "frame")
  public void frame(EcgWaveformView view, ReadableMap frame) {
    view.setFrame(frame);
  }

  @ReactProp(name = "playing")
  public void playing(EcgWaveformView view, boolean playing) {
    view.setPlaying(playing);
  }

  @ReactProp(name = "signalColor", customType = "Color")
  public void signalColor(EcgWaveformView view, Integer color) {
    view.signalColor = color == null ? 0xffff829b : color;
    view.invalidate();
  }

  @ReactProp(name = "gridColor", customType = "Color")
  public void gridColor(EcgWaveformView view, Integer color) {
    view.gridColor = color == null ? 0xff2b303b : color;
    view.invalidate();
  }

  @Override
  public void onDropViewInstance(EcgWaveformView view) {
    view.setPlaying(false);
    super.onDropViewInstance(view);
  }
}
