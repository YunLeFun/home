import Foundation
import HomeDeviceKit

/// An explicit allowlist. Most switch entities are settings, not lights.
public struct HALight: Codable, Identifiable, Hashable {
  public let endpoint: HAEndpoint
  public let entityID: String
  public let name: String
  public let room: HomeRoom
  public var id: String { endpoint.baseURL.absoluteString + "#" + entityID }
  public var label: String { room.name + " · " + name }

  static func load(from defaults: UserDefaults) -> [Self] {
    guard let data = defaults.data(forKey: "yun-home:ha-lights:v1"),
          let lights = try? JSONDecoder().decode([Self].self, from: data) else { return [] }
    var seen = Set<String>()
    return lights.filter {
      $0.entityID.wholeMatch(of: #/switch\.[a-z0-9_]+/#) != nil && seen.insert($0.id).inserted
    }
  }
}

extension HomeStore {
  public var lights: [HALight] {
    configuredLights.filter { light in haDevices.contains { $0.binding.endpoint == light.endpoint } }
  }

  public func connection(for light: HALight) -> HomeAssistantClimate? {
    let device = haDevices.first { $0.binding.endpoint == light.endpoint }
    return device.flatMap { haConnections[$0.id] }
  }

  public func lightPower(_ light: HALight) -> Bool? {
    guard let connection = connection(for: light), connection.state == .online else { return nil }
    return connection.switchPower[light.entityID]
  }

  public func setLight(_ light: HALight, power: Bool) {
    guard lights.contains(light) else { return }
    connection(for: light)?.setSwitch(light.entityID, power: power)
  }
}
