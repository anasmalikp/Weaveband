import Foundation
import CoreBluetooth
import QuartzCore
import React
import VeepooBleSDK

/// Isolated diagnostic harness emitting raw PPG/ECG/ACC/GATT packets on VeepooRawTestEvent.
@objc(VeepooRawTest)
final class VeepooRawTestBridge: RCTEventEmitter {
  private var hasListeners = false
  private var activeMode: String?
  private var autoStopWorkItem: DispatchWorkItem?

  override static func requiresMainQueueSetup() -> Bool { false }
  override func supportedEvents() -> [String]! { ["VeepooRawTestEvent"] }
  override func startObserving() { hasListeners = true }
  override func stopObserving() { hasListeners = false }

  private var peripheral: VPPeripheralManage? {
    VPPeripheralManage.shareVPPeripheralManager()
  }

  private func emitRaw(event: String, mode: String, source: String, extra: [String: Any] = [:]) {
    guard hasListeners else { return }
    var body: [String: Any] = [
      "event": event,
      "mode": mode,
      "source": source,
      "elapsedNanos": CACurrentMediaTime() * 1_000_000_000.0,
      "timestampMs": Date().timeIntervalSince1970 * 1000.0
    ]
    for (k, v) in extra { body[k] = v }
    sendEvent(withName: "VeepooRawTestEvent", body: body)
  }

  @objc(getDiagnosticInfo:rejecter:)
  func getDiagnosticInfo(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let m = peripheral?.peripheralModel
    var servicesOut: [[String: Any]] = []
    if let cbServices = peripheral?.peripheral?.services {
      for svc in cbServices {
        let chars: [[String: Any]] = (svc.characteristics ?? []).map { ch in
          [
            "uuid": ch.uuid.uuidString,
            "properties": ch.properties.rawValue,
            "flags": ch.properties.contains(.notify) ? "NOTIFY" : "OTHER"
          ]
        }
        servicesOut.append(["uuid": svc.uuid.uuidString, "characteristics": chars])
      }
    }
    resolve([
      "connected": m != nil,
      "address": m?.deviceAddress ?? "",
      "originProtocolVersion": m?.originProtocolVersion ?? 0,
      "ecgSupported": (m?.ecgType ?? 0) > 0,
      "fiveMinHeartSupported": (m?.heartType ?? 0) > 0,
      "spo2Supported": (m?.spo2hType ?? 0) > 0,
      "tempSupported": (m?.temperatureType ?? 0) > 0,
      "sportModelSupported": (m?.sportModelType ?? 0) > 0,
      "mtu": peripheral?.peripheral?.maximumWriteValueLength(for: .withoutResponse) ?? 20,
      "gattServices": servicesOut
    ])
  }

  @objc(startRawDiagnosticStream:resolver:rejecter:)
  func startRawDiagnosticStream(
    _ mode: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    guard let manager = peripheral, manager.peripheralModel != nil else {
      reject("DISCONNECTED", "Connect your band before starting raw diagnostics.", nil)
      return
    }
    stopInternal()
    activeMode = mode

    let work = DispatchWorkItem { [weak self] in
      guard let self, self.activeMode == mode else { return }
      self.emitRaw(event: "status", mode: mode, source: "autoStopTimer", extra: [
        "message": "60s safety timeout reached; restored low-power idle."
      ])
      self.stopInternal()
    }
    autoStopWorkItem = work
    DispatchQueue.main.asyncAfter(deadline: .now() + 60.0, execute: work)

    if mode == "live_heart" {
      manager.veepooSDKStartDetectHeart { [weak self] state, bpm in
        self?.emitRaw(event: "packet", mode: mode, source: "startDetectHeart", extra: [
          "bpm": bpm,
          "heartStatus": "\(state)"
        ])
      }
      resolve(["mode": mode, "started": true])
    } else if mode == "ppg_realtime" || mode == "spo2_ppg" {
      emitRaw(event: "status", mode: mode, source: "iosStub", extra: [
        "message": "iOS SDK raw green-light PPG callback requires verifying VeepooBleSDK selector on Xcode target."
      ])
      resolve(["mode": mode, "started": true, "stub": true])
    } else if mode == "live_ecg_ppg" {
      manager.veepooSDKStartDetectECG(withStart: true) { [weak self] state, hr, hrv, samples in
        self?.emitRaw(event: "packet", mode: mode, source: "ecgAdc", extra: [
          "hr": hr,
          "hrv": hrv,
          "samples": samples ?? []
        ])
      }
      resolve(["mode": mode, "started": true])
    } else if mode == "gatt_sniffer" {
      manager.veepooSDKStartRawHexNotifyCallback { [weak self] charUuid, data in
        let bytes = [UInt8](data)
        let hex = bytes.map { String(format: "%02X", $0) }.joined(separator: " ")
        self?.emitRaw(event: "packet", mode: mode, source: "gattNotify", extra: [
          "characteristicUuid": charUuid,
          "byteLength": bytes.count,
          "hex": hex,
          "bytes": bytes.map { Int($0) }
        ])
      }
      resolve(["mode": mode, "started": true])
    } else {
      reject("INVALID_MODE", "Mode must be live_heart, ppg_realtime, spo2_ppg, live_ecg_ppg, or gatt_sniffer.", nil)
    }
  }

  @objc(stopRawDiagnosticStream:rejecter:)
  func stopRawDiagnosticStream(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    stopInternal()
    resolve(nil)
  }

  private func stopInternal() {
    autoStopWorkItem?.cancel()
    autoStopWorkItem = nil
    guard let manager = peripheral else {
      activeMode = nil
      return
    }
    if activeMode == "live_heart" {
      manager.veepooSDKStopDetectHeart()
    } else if activeMode == "live_ecg_ppg" {
      manager.veepooSDKStartDetectECG(withStart: false) { _, _, _, _ in }
    }
    activeMode = nil
  }
}
