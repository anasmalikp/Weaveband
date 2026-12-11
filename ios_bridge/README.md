# Standalone iOS Veepoo Bridge (`VPPeripheralManage`)

`PulseBand` currently ships an Android Gradle project (`PulseBand/android/`). When initializing the React Native `ios/` workspace:

1. Add `VeepooBleSDK` via CocoaPods (`pod 'VeepooBleSDK'`) and include `NSBluetoothAlwaysUsageDescription` in `Info.plist`.
2. Add `BandBridge.m` and `BandBridge.swift` to the Xcode target (creating a Swift bridging header importing `<React/RCTBridgeModule.h>` and `<React/RCTEventEmitter.h>`).
3. Both files expose the `Band` native module (`NativeModules.Band`) matching the Android `BandModule.java` contract and serialize all `VPPeripheralManage` BLE calls on `com.pulseband.veepoo.serial`.
