import SwiftUI
import HomeCore
import HomeDeviceKit

struct HADeviceTile: View {
  let store: HomeStore
  let device: HADeviceBinding
  let select: () -> Void

  private var connection: HomeAssistantClimate? { store.haConnections[device.id] }
  private var active: Bool { store.isHAActive(device.id) }
  private var displayPower: Bool { store.haDisplayPower(device.id) }
  private var tone: HomeTone { connection?.displayMode == "heat" ? .heat : .cool }
  private var pending: Bool { connection?.pending == true }
  private var disabled: Bool { connection?.canControl != true }
  private var hasWarning: Bool { connection?.error != nil || connection?.snapshot?.unsupportedReason != nil }

  var body: some View {
    HomeDeviceTile(
      title: device.name,
      status: store.haStatus(device.id),
      statusIsWarning: hasWarning,
      room: device.room,
      active: displayPower,
      tone: tone,
      powerPending: pending,
      powerDisabled: disabled,
      powerHelp: displayPower ? "关闭空调" : "开启空调",
      powerAccessibility: "\(displayPower ? "关闭" : "开启")\(device.label)",
      openAccessibility: "查看\(device.label)",
      onOpen: select,
      onToggle: { store.toggleHADevice(device.id) }
    ) {
      DeviceBadge(device: .airConditioner, size: 44, active: active)
    }
    .contextMenu {
      Button(displayPower ? "关闭" : "开启", systemImage: "power") {
        store.toggleHADevice(device.id)
      }
      .disabled(disabled)
      Menu("移动到房间", systemImage: "door.left.hand.open") {
        ForEach(store.rooms) { room in
          Button {
            store.moveHADevice(device.id, to: room)
          } label: {
            if room == device.room { Label(room.name, systemImage: "checkmark") }
            else { Text(room.name) }
          }
        }
      }
      Divider()
      Button("查看详情", systemImage: "info.circle", action: select)
    }
  }
}

struct HALightTile: View {
  let store: HomeStore
  let light: HALight

  var body: some View {
    let connection = store.connection(for: light)
    let power = store.lightPower(light)
    let pending = connection?.pendingSwitches[light.entityID]
    let error = connection?.switchErrors[light.entityID]
    let active = power == true
    let statusText = error ?? (pending != nil ? "等待确认" : power.map { $0 ? "已开启" : "已关闭" } ?? "暂不可用")
    HomeDeviceTile(
      title: light.name,
      status: statusText,
      statusIsWarning: error != nil,
      room: light.room,
      active: active,
      tone: .warm,
      powerPending: pending != nil,
      powerDisabled: power == nil,
      powerHelp: active ? "关灯" : "开灯",
      powerAccessibility: "\(active ? "关闭" : "开启")\(light.label)",
      showsDisclosure: false,
      onToggle: { store.setLight(light, power: !(power ?? false)) }
    ) {
      SymbolBadge(symbol: active ? "lightbulb.fill" : "lightbulb", tone: .warm, size: 44, active: active)
    }
    .contextMenu {
      Button(active ? "关灯" : "开灯", systemImage: active ? "lightbulb.slash" : "lightbulb.fill") {
        store.setLight(light, power: !(power ?? false))
      }
      .disabled(power == nil || pending != nil)
    }
  }
}
