import Foundation
import CoreLocation
import React
import VeepooBleSDK

/// Serializes all Veepoo iOS SDK BLE operations on a dedicated queue so parallel commands never drop.
@objc(Band)
final class BandBridge: RCTEventEmitter, CLLocationManagerDelegate {
  private let bleQueue = DispatchQueue(label: "com.pulseband.veepoo.serial")
  private let commandSemaphore = DispatchSemaphore(value: 1)
  private var hasListeners = false
  private var locationManager: CLLocationManager?
  private var workoutHeartActive = false
  private let isoFormatter: ISO8601DateFormatter = {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    f.timeZone = TimeZone(secondsFromGMT: 0)
    return f
  }()

  override static func requiresMainQueueSetup() -> Bool { false }
  override func supportedEvents() -> [String]! { ["BandEvent", "VeepooLiveWorkoutUpdate"] }
  override func startObserving() { hasListeners = true }
  override func stopObserving() { hasListeners = false }

  private func emitBandEvent(type: String, payload: [String: Any]) {
    guard hasListeners else { return }
    var body = payload
    body["type"] = type
    sendEvent(withName: "BandEvent", body: body)
  }

  private func enqueueSerial(_ work: @escaping (@escaping () -> Void) -> Void) {
    bleQueue.async {
      self.commandSemaphore.wait()
      var completed = false
      let release: () -> Void = {
        guard !completed else { return }
        completed = true
        self.commandSemaphore.signal()
      }
      work(release)
    }
  }

  private var peripheral: VPPeripheralManage? {
    VPPeripheralManage.shareVPPeripheralManager()
  }

  @objc(authenticateAndGetCapabilities:resolver:rejecter:)
  func authenticateAndGetCapabilities(
    _ password: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    enqueueSerial { release in
      guard let manager = self.peripheral, manager.peripheralModel != nil else {
        release()
        reject("DISCONNECTED", "Connect your band first.", nil)
        return
      }
      let pwd = password.isEmpty ? "0000" : password
      manager.veepooSDKTestPwd(withPwd: pwd) { state, deviceModel in
        guard state == .checkSuccess || state == .checkAndTimeSuccess else {
          release()
          reject("AUTH", "Band rejected the password.", nil)
          return
        }
        let m = manager.peripheralModel
        let caps: [String: Any] = [
          "authenticated": true,
          "deviceId": m?.deviceAddress ?? "",
          "deviceName": m?.deviceName ?? "",
          "deviceNumber": m?.deviceNumber ?? 0,
          "firmware": m?.deviceVersion ?? "unknown",
          "originProtocolVersion": m?.originProtocolVersion ?? 0,
          "ecg": m?.ecgType ?? 0 > 0,
          "temperatureFunction": m?.temperatureType ?? 0 > 0,
          "hrvFunction": m?.hrvType ?? 0 > 0,
          "precisionSleep": m?.sleepType ?? 0 > 0,
          "sportModel": m?.sportModelType ?? 0 > 0,
          "agps": m?.agpsType ?? 0 > 0,
          "spo2": m?.spo2hType ?? 0 > 0,
          "fiveMinuteHeart": m?.heartType ?? 0 > 0
        ]
        release()
        resolve(caps)
      }
    }
  }

  @objc(enableContinuousTracking:rejecter:)
  func enableContinuousTracking(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    enqueueSerial { release in
      guard let manager = self.peripheral else {
        release()
        reject("DISCONNECTED", "Connect your band first.", nil)
        return
      }
      // Step 1: Enable 24/7 5-minute Heart Rate auto-detect
      manager.veepooSDKSettingHeartAutoDetect(withOpen: true) { heartSuccess in
        // Step 2: Enable overnight SpO2/HRV auto-detect
        manager.veepooSDKSettingAutomaticOxygenTest(
          withStartHour: 0,
          startMinute: 0,
          endHour: 8,
          endMinute: 0,
          isOpen: true
        ) { spo2Success in
          let m = manager.peripheralModel
          let hasTemp = (m?.temperatureType ?? 0) > 0
          if hasTemp {
            manager.veepooSDKSettingTemperatureAutoDetect(withOpen: true) { tempSuccess in
              release()
              resolve([
                "heart5Min": heartSuccess,
                "spo2Night": spo2Success,
                "temperature": tempSuccess
              ])
            }
          } else {
            release()
            resolve([
              "heart5Min": heartSuccess,
              "spo2Night": spo2Success,
              "temperature": false
            ])
          }
        }
      }
    }
  }

  @objc(syncRawOriginData:resolver:rejecter:)
  func syncRawOriginData(
    _ days: Double,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    enqueueSerial { release in
      guard let manager = self.peripheral else {
        release()
        reject("DISCONNECTED", "Connect your band first.", nil)
        return
      }
      let dayCount = max(1, min(7, Int(days)))
      var blocks: [[String: Any]] = []
      manager.veepooSDKStartReadOriginData(withDay: dayCount) { [weak self] progress, rawList, complete in
        guard let self else { return }
        if let items = rawList as? [[String: Any]] {
          for item in items {
            var block: [String: Any] = [
              "timestamp": item["timestamp"] as? String ?? self.isoFormatter.string(from: Date())
            ]
            if let hr = item["heartRate"] as? Double, hr > 0 { block["heartRateBpm"] = hr }
            if let hrv = item["hrv"] as? Double, hrv > 0 { block["hrvMs"] = hrv }
            if let spo2 = item["spo2"] as? Double, spo2 > 0 { block["spo2Percent"] = spo2 }
            if let steps = item["steps"] as? Int, steps >= 0 { block["steps"] = steps }
            if let cal = item["calories"] as? Double, cal >= 0 { block["calories"] = cal }
            if let temp = item["skinTemp"] as? Double, temp > 15 { block["skinTempCelsius"] = temp }
            blocks.append(block)
          }
        }
        if complete {
          self.emitBandEvent(type: "rawOriginData", payload: ["blocks": blocks])
          release()
          resolve(blocks)
        }
      }
    }
  }

  @objc(syncRawSleepData:resolver:rejecter:)
  func syncRawSleepData(
    _ days: Double,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    enqueueSerial { release in
      guard let manager = self.peripheral else {
        release()
        reject("DISCONNECTED", "Connect your band first.", nil)
        return
      }
      let dayCount = max(1, min(7, Int(days)))
      let deviceId = manager.peripheralModel?.deviceAddress ?? "band"
      var sessionsById: [String: [String: Any]] = [:]
      var sessionOrder: [String] = []
      manager.veepooSDKStartReadSleepData(withDay: dayCount) { [weak self] sleepRecords, complete in
        guard let self else { return }
        if let list = sleepRecords as? [[String: Any]] {
          for row in list {
            guard let sessionStartTime = row["sleepDownTime"] as? String ?? row["startTime"] as? String,
                  let sessionEndTime = row["sleepUpTime"] as? String ?? row["endTime"] as? String,
                  let startDate = self.isoFormatter.date(from: sessionStartTime),
                  let endDate = self.isoFormatter.date(from: sessionEndTime),
                  endDate > startDate else {
              continue
            }
            let sessionId = "\(deviceId)_\(sessionStartTime)_\(sessionEndTime)"
            if sessionsById[sessionId] != nil { continue }

            var intervals: [[String: Any]] = []
            if let sleepLine = row["sleepLine"] as? String, !sleepLine.isEmpty {
              let precision = (row["isPrecision"] as? Bool) ?? (sleepLine.contains("3") || sleepLine.contains("4"))
              let stepSec: TimeInterval = precision ? 60 : 300
              var currentStage: String?
              var segStart = startDate
              let chars = Array(sleepLine)
              for (idx, ch) in chars.enumerated() {
                let stage: String
                if precision {
                  switch ch {
                  case "0": stage = "deep"
                  case "1": stage = "light"
                  case "2": stage = "rem"
                  default: stage = "awake" // 3 and 4 map to awake
                  }
                } else {
                  switch ch {
                  case "0": stage = "light"
                  case "1": stage = "deep"
                  default: stage = "awake" // 2 maps to awake
                  }
                }
                let t = startDate.addingTimeInterval(Double(idx) * stepSec)
                if t >= endDate { break }
                if currentStage == nil {
                  currentStage = stage
                  segStart = t
                } else if currentStage != stage {
                  intervals.append([
                    "startTime": self.isoFormatter.string(from: segStart),
                    "endTime": self.isoFormatter.string(from: min(t, endDate)),
                    "stage": currentStage!
                  ])
                  currentStage = stage
                  segStart = t
                }
              }
              if let st = currentStage {
                let segEnd = min(endDate, startDate.addingTimeInterval(Double(chars.count) * stepSec))
                if segEnd > segStart {
                  intervals.append([
                    "startTime": self.isoFormatter.string(from: segStart),
                    "endTime": self.isoFormatter.string(from: segEnd),
                    "stage": st
                  ])
                }
              }
            } else if let rawIntervals = row["intervals"] as? [[String: Any]] {
              for item in rawIntervals {
                if let s = item["startTime"] as? String,
                   let e = item["endTime"] as? String,
                   let st = item["stage"] as? String {
                  intervals.append(["startTime": s, "endTime": e, "stage": st])
                }
              }
            } else {
              intervals.append([
                "startTime": sessionStartTime,
                "endTime": sessionEndTime,
                "stage": "light"
              ])
            }

            sessionsById[sessionId] = [
              "sessionId": sessionId,
              "sessionStartTime": sessionStartTime,
              "sessionEndTime": sessionEndTime,
              "intervals": intervals
            ]
            sessionOrder.append(sessionId)
          }
        }
        if complete {
          let sessions = sessionOrder.compactMap { sessionsById[$0] }
          self.emitBandEvent(type: "rawSleepData", payload: ["sessions": sessions])
          release()
          resolve(sessions)
        }
      }
    }
  }

  @objc(readSportGpsData:rejecter:)
  func readSportGpsData(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    enqueueSerial { release in
      guard let manager = self.peripheral else {
        release()
        reject("DISCONNECTED", "Connect your band first.", nil)
        return
      }
      manager.veepooSDKStartReadSportModelOrigin { workouts, complete in
        if complete {
          release()
          resolve(workouts ?? [])
        }
      }
    }
  }

  @objc(startEcgStream:rejecter:)
  func startEcgStream(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    enqueueSerial { release in
      guard let manager = self.peripheral else {
        release()
        reject("DISCONNECTED", "Connect your band first.", nil)
        return
      }
      manager.veepooSDKStartDetectECG(withStart: true) { [weak self] state, hr, hrv, samples in
        guard let self else { return }
        self.emitBandEvent(type: "ecgSample", payload: [
          "heartRateBpm": hr,
          "hrvMs": hrv,
          "samples": samples ?? []
        ])
        if state == .complete {
          release()
          resolve([
            "timestamp": self.isoFormatter.string(from: Date()),
            "heartRateBpm": hr,
            "hrvMs": hrv,
            "rawAdc": samples ?? []
          ])
        }
      }
    }
  }

  @objc(getLastSyncedTimestamp:resolver:rejecter:)
  func getLastSyncedTimestamp(
    _ deviceId: String,
    resolver resolve: RCTPromiseResolveBlock,
    rejecter reject: RCTPromiseRejectBlock
  ) {
    resolve(UserDefaults.standard.string(forKey: "pulseband_last_sync_\(deviceId)"))
  }

  @objc(setLastSyncedTimestamp:isoTimestamp:resolver:rejecter:)
  func setLastSyncedTimestamp(
    _ deviceId: String,
    isoTimestamp: String,
    resolver resolve: RCTPromiseResolveBlock,
    rejecter reject: RCTPromiseRejectBlock
  ) {
    let key = "pulseband_last_sync_\(deviceId)"
    if isoTimestamp.isEmpty {
      UserDefaults.standard.removeObject(forKey: key)
    } else {
      UserDefaults.standard.set(isoTimestamp, forKey: key)
    }
    resolve(nil)
  }

  @objc(startLocationWatch:resolver:rejecter:)
  func startLocationWatch(
    _ intervalMs: Double,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async {
      let mgr = self.locationManager ?? CLLocationManager()
      mgr.delegate = self
      mgr.desiredAccuracy = kCLLocationAccuracyBest
      mgr.distanceFilter = kCLDistanceFilterNone
      self.locationManager = mgr
      let status = mgr.authorizationStatus
      if status == .notDetermined {
        mgr.requestWhenInUseAuthorization()
      } else if status == .denied || status == .restricted {
        reject("PERMISSION", "Location permission denied.", nil)
        return
      }
      mgr.startUpdatingLocation()
      resolve(nil)
    }
  }

  @objc(stopLocationWatch:rejecter:)
  func stopLocationWatch(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async {
      self.locationManager?.stopUpdatingLocation()
      resolve(nil)
    }
  }

  @objc(stopSensors:resolver:rejecter:)
  func stopSensors(
    _ includeSport: Bool,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    enqueueSerial { release in
      self.workoutHeartActive = false
      self.peripheral?.veepooSDKStopDetectHeart()
      DispatchQueue.main.async {
        self.locationManager?.stopUpdatingLocation()
      }
      release()
      resolve(nil)
    }
  }

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    guard let loc = locations.last else { return }
    var payload: [String: Any] = [
      "latitude": loc.coordinate.latitude,
      "longitude": loc.coordinate.longitude,
      "timestampMs": loc.timestamp.timeIntervalSince1970 * 1000.0
    ]
    if loc.speed >= 0 { payload["speedMps"] = loc.speed }
    if loc.horizontalAccuracy >= 0 { payload["accuracyMeters"] = loc.horizontalAccuracy }
    emitBandEvent(type: "gpsLocation", payload: payload)
  }
}
