import SwiftUI
import HomeCore

struct HADeviceTile: View {
  let store: HomeStore
  let device: HADeviceBinding
  let select: () -> Void
  var body: some View {
    HomeCard {
      VStack(alignment: .leading, spacing: 17) {
        HStack {
          Button(action: select) { DeviceBadge(device: .airConditioner, size: 44) }
            .buttonStyle(.plain).accessibilityLabel("查看\(device.label)")
          Spacer()
          Button { store.toggleHADevice(device.id) } label: {
            Image(systemName: "power").foregroundStyle(store.haDisplayPower(device.id) ? HomeTheme.brand : .secondary)
          }.disabled(store.haConnections[device.id]?.canControl != true)
            .accessibilityLabel("\(store.haDisplayPower(device.id) ? "关闭" : "开启")\(device.label)")
        }
        Button(action: select) {
          VStack(alignment: .leading, spacing: 7) {
            Text(device.name).font(.headline).foregroundStyle(.primary).lineLimit(2)
            Text(store.haStatus(device.id)).font(.subheadline).foregroundStyle(.secondary)
            Label(device.room.name, systemImage: device.room.symbol)
              .font(.caption).foregroundStyle(.tertiary).padding(.top, 7)
          }.frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
        }.buttonStyle(.plain)
      }
    }
  }
}

struct HALightControl: View {
  let store: HomeStore
  let light: HALight

  var body: some View {
    let connection = store.connection(for: light)
    let power = store.lightPower(light)
    let pending = connection?.pendingSwitches[light.entityID]
    let error = connection?.switchErrors[light.entityID]
    HStack(spacing: 12) {
      Image(systemName: power == true ? "lightbulb.fill" : "lightbulb")
        .font(.title2).foregroundStyle(power == true ? Color.orange : .secondary)
      VStack(alignment: .leading, spacing: 3) {
        Text(light.label).font(.callout.weight(.medium))
        Text(error ?? (pending != nil ? "等待确认" : power.map { $0 ? "已开启" : "已关闭" } ?? "暂不可用"))
          .font(.caption).foregroundStyle(error == nil ? Color.secondary : .orange)
      }
      Spacer()
      Toggle(light.label, isOn: Binding(get: { pending ?? power ?? false },
                                        set: { store.setLight(light, power: $0) }))
        .labelsHidden().toggleStyle(.switch).controlSize(.small)
        .disabled(power == nil || pending != nil)
    }
  }
}
