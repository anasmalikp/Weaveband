# Vendor ECG native libraries

Unmodified `libnative-lib.so` files from the supplied
`Android_Ble_SDK/android_sdk_source/jniLibs/<abi>/` distribution.
These provide `com.vp.cso.hrvreport.JNIChange`'s ECG and HRV native entry points
and are separate from the protocol AAR. Keep all four ABI copies when updating
the vendor SDK. Vendor attribution and license are in `docs/VENDOR_README.md`.

Gradle packages this standard `src/main/jniLibs` directory into the APK.
