@_exported import CuteACCore
import Foundation

public enum DeviceKind: String, Codable, CaseIterable, Identifiable {
  case airConditioner = "air-conditioner"
  case fan
  case robotVacuum = "robot-vacuum"
  case handWarmer = "hand-warmer"
  case television
  case nightLight = "night-light"

  public var id: String { rawValue }
  public var name: String {
    switch self {
    case .airConditioner: "云端空调"
    case .fan: "云端风扇"
    case .robotVacuum: "扫地机器人"
    case .handWarmer: "暖手宝"
    case .television: "云端电视"
    case .nightLight: "床头小夜灯"
    }
  }
  public var symbol: String {
    switch self {
    case .airConditioner: "air.conditioner.horizontal"
    case .fan: "fan"
    case .robotVacuum: "circle.dotted.circle"
    case .handWarmer: "hand.raised.fingers.spread"
    case .television: "tv"
    case .nightLight: "moon.stars"
    }
  }
}

public struct HomeRoom: RawRepresentable, Codable, Hashable, CaseIterable, Identifiable, Sendable {
  public let rawValue: String
  public init(rawValue: String) { self.rawValue = rawValue }
  public static let living = HomeRoom(rawValue: "living-room")
  public static let bedroom = HomeRoom(rawValue: "bedroom")
  public static let utility = HomeRoom(rawValue: "utility-room")
  public static let unassigned = HomeRoom(rawValue: "unassigned")
  public static let allCases: [HomeRoom] = [.living, .bedroom, .utility]
  public init(name: String) {
    let name = String(name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(60))
    self = Self.allCases.first { $0.name == name }
      ?? (name.isEmpty || name == "未分配" ? .unassigned : HomeRoom(rawValue: "room:" + name))
  }
  public init(from decoder: Decoder) throws { rawValue = try decoder.singleValueContainer().decode(String.self) }
  public func encode(to encoder: Encoder) throws {
    var container = encoder.singleValueContainer()
    try container.encode(rawValue)
  }
  public var id: String { rawValue }
  public var name: String {
    switch rawValue {
    case "living-room": "客厅"
    case "bedroom": "卧室"
    case "utility-room": "家政区"
    case "unassigned": "未分配"
    default: rawValue.hasPrefix("room:") ? String(rawValue.dropFirst(5)) : rawValue
    }
  }
  public var symbol: String {
    switch rawValue {
    case "living-room": "sofa"
    case "bedroom": "bed.double"
    case "utility-room": "washer"
    default: name.contains("卧") ? "bed.double" : "door.left.hand.open"
    }
  }
}

// The air conditioner's state (`ACState`, `ACMode`) comes from CuteACCore,
// re-exported below, so CuteAC and Yun Home share one definition. Field names
// and raw values follow types/device.ts.

public struct FanState: Codable, Equatable {
  public var power = false
  public var speed = 1
  public var oscillating = false
  public var autoOffAt: Date?
  public var stateChangedAt = Date(timeIntervalSince1970: 0)
  public init() {}
}

public enum RobotStatus: String, Codable {
  case docked, cleaning, paused, returning, charging
}
public enum RobotMode: String, Codable, CaseIterable {
  case quiet, standard, turbo
  public var name: String {
    switch self { case .quiet: "安静"; case .standard: "标准"; case .turbo: "强力" }
  }
}
public struct RobotState: Codable, Equatable {
  public var status = RobotStatus.docked
  public var mode = RobotMode.standard
  public var progress = 0.0
  public var battery = 86
  public var cleanedArea = 0.0
  public var stateChangedAt = Date(timeIntervalSince1970: 0)
  public init() {}
}

public enum WarmerLevel: String, Codable, CaseIterable {
  case low, medium, high
  public var temperature: Int {
    switch self { case .low: 38; case .medium: 42; case .high: 48 }
  }
  public var name: String {
    switch self { case .low: "低温"; case .medium: "适中"; case .high: "暖热" }
  }
}
public struct WarmerState: Codable, Equatable {
  public var power = false
  public var level = WarmerLevel.medium
  public var temperature = 42
  public var autoOffAt: Date?
  public var stateChangedAt = Date(timeIntervalSince1970: 0)
  public init() {}
}

public struct TelevisionState: Codable, Equatable {
  public static let defaultSource = "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4"
  public static let legacyDefaultSource = "https://media.w3.org/2010/05/sintel/trailer.mp4"
  public var power = false
  public var playing = false
  public var volume = 45
  public var muted = false
  public var sourceUrl = Self.defaultSource
  public var stateChangedAt = Date(timeIntervalSince1970: 0)
  public init() {}

  public static func isValidSource(_ value: String) -> Bool {
    guard value.count <= 2048, let url = URL(string: value),
          url.scheme?.lowercased() == "https", let host = url.host, !host.isEmpty,
          url.user == nil, url.password == nil else { return false }
    return true
  }
}

public struct NightLightState: Codable, Equatable {
  public var power = false
  public var stateChangedAt = Date(timeIntervalSince1970: 0)
  public init() {}
}

public enum ACAction { case toggle, temperature(Double), mode(ACMode), fan(ACFanSpeed) }
public enum FanAction { case toggle, speed(Int), oscillation, timer(Int?) }
public enum RobotAction { case start, pause, resume, `return`, dock, mode(RobotMode) }
public enum WarmerAction { case toggle, level(WarmerLevel), timer(Int?) }
public enum TelevisionAction { case toggle, play, pause, volume(Int), mute, source(String) }
public enum NightLightAction { case toggle, power(Bool) }
public enum HomeAction {
  case ac(ACAction), fan(FanAction), robot(RobotAction), warmer(WarmerAction), tv(TelevisionAction), nightLight(NightLightAction)
  case move(DeviceKind, HomeRoom), allOff
}
