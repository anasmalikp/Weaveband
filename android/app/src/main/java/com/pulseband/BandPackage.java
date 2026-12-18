package com.pulseband;

import com.facebook.react.ReactPackage;
import com.facebook.react.bridge.*;
import com.facebook.react.uimanager.ViewManager;
import java.util.*;

/** Registers the band connection with React Native. */
public final class BandPackage implements ReactPackage {
  public List<NativeModule> createNativeModules(ReactApplicationContext context) {
    return Arrays.asList(new BandModule(context), new VeepooRawTestModule(context), new WearDetectionTestModule(context));
  }

  public List<ViewManager> createViewManagers(ReactApplicationContext context) {
    return Arrays.asList(new EcgWaveformManager(), new ProgressRingManager(), new WorkoutRouteManager());
  }
}
