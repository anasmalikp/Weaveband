# Add project specific ProGuard rules here.
# By default, the flags in this file are appended to flags specified
# in /usr/local/Cellar/android-sdk/24.3.3/tools/proguard/proguard-android.txt
# You can edit the include path and order by changing the proguardFiles
# directive in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# Add any project specific keep options here:
# Vendor SDK uses reflection and native entry points; preserve its public contracts.
-keep class com.veepoo.** { *; }
# ECG JNI exports use these exact Java class and method names.
-keep class com.vp.cso.** { *; }
-keep class com.inuker.** { *; }
-keep class com.jieli.** { *; }
-keep class com.goodix.** { *; }
-keep class com.abupdate.** { *; }
-keep class com.google.gson.** { *; }
-keepattributes Signature,*Annotation*,InnerClasses,EnclosingMethod

# The separately installed, same-signature hardware test calls these entry points.
-keep class com.pulseband.BandConnectionManager {
    static com.pulseband.BandConnectionManager get(android.content.Context);
    public void readRrHistory(double, double, com.facebook.react.bridge.Promise);
}
