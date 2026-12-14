import SwiftUI
import HomeCore
import HomePlugins

struct DesktopCompanionControls: View {
  @Bindable var store: HomeStore
  var body: some View {
    HomeVisibilityToggle(title: "桌面空调", symbol: "air.conditioner.horizontal", isOn: $store.showDesktopAC)
    HomeVisibilityToggle(title: "桌面遥控器", symbol: "appletvremote.gen4", isOn: $store.showDesktopRemote)
    HomeVisibilityToggle(title: "配件始终置顶", symbol: "pin", isOn: $store.desktopAlwaysOnTop)
      .disabled(!store.showDesktopAC && !store.showDesktopRemote)
  }
}

struct HomeVisibilityToggle: View {
  let title: String
  let symbol: String
  @Binding var isOn: Bool
  var body: some View {
    HStack(spacing: 10) {
      Label(title, systemImage: symbol)
      Spacer(minLength: 8)
      Toggle(title, isOn: $isOn).labelsHidden().accessibilityLabel(title)
    }
  }
}

struct QuickControls: View {
  @Bindable var store: HomeStore
  @Bindable var presentation: HomeWindowPresentation
  let setMainWindowVisible: (Bool) -> Void
  let openHome: () -> Void
  let openDevice: (DeviceKind) -> Void
  var openHA: (String) -> Void = { _ in }
  var openPlugin: (String) -> Void = { _ in }
  let openSettings: () -> Void

  @State private var measuredHeight: CGFloat = 0

  private var hasRealDevices: Bool { !store.haDevices.isEmpty || !store.lights.isEmpty }
  private var hasVirtualDevices: Bool { !store.virtualDevices.isEmpty }
  private var hasPlugins: Bool { !store.snapshot.plugins.isEmpty }
  private var showSectionHeaders: Bool {
    [hasRealDevices, hasVirtualDevices, hasPlugins].filter { $0 }.count > 1
  }
  private var estimatedHeight: CGFloat {
    let rows = store.virtualDevices.count + store.haDevices.count + store.lights.count + store.snapshot.plugins.count
    return CGFloat(rows) * 52 + (showSectionHeaders ? 60 : 0)
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 14) {
      HStack(spacing: 10) {
        SymbolBadge(symbol: "house.fill", tone: .brand, size: 38)
        VStack(alignment: .leading, spacing: 3) {
          Text("云之彼端").font(.headline)
          Text("\(store.activeCount) 台设备运行中")
            .font(.caption).foregroundStyle(.secondary)
            .contentTransition(.numericText())
        }
        Spacer()
        if store.activeCount > 0 {
          Button { store.send(.allOff) } label: {
            Label("全部关闭", systemImage: "power")
          }
          .buttonStyle(.bordered)
          .controlSize(.small)
          .help("全部关闭所有运行中的设备")
          .accessibilityLabel("全部关闭")
        }
        Button(action: openSettings) { Image(systemName: "gearshape") }
          .buttonStyle(.borderless).help("设置…").accessibilityLabel("打开设置")
      }
      Divider()
      ScrollView {
        VStack(alignment: .leading, spacing: 6) {
          if hasRealDevices {
            if showSectionHeaders { QuickSectionTitle("真实设备") }
            ForEach(store.haDevices) { device in
              let connection = store.haConnections[device.id]
              QuickControlRow(
                title: device.label,
                status: store.haStatus(device.id),
                statusIsWarning: connection?.error != nil || connection?.snapshot?.unsupportedReason != nil,
                isOn: store.haDisplayPower(device.id),
                pending: connection?.pending == true,
                disabled: connection?.canControl != true,
                openAccessibility: "打开\(device.label)详情",
                toggleAccessibility: "\(device.label)电源",
                onOpen: { openHA(device.id) },
                onToggle: { store.setHADevicePower($0, for: device.id) }
              ) {
                DeviceBadge(device: .airConditioner, size: 34, active: store.isHAActive(device.id))
              }
            }
            ForEach(store.lights) { light in
              let connection = store.connection(for: light)
              let power = store.lightPower(light)
              let pending = connection?.pendingSwitches[light.entityID]
              let error = connection?.switchErrors[light.entityID]
              let active = power == true
              QuickControlRow(
                title: light.label,
                status: error ?? (pending != nil ? "等待确认" : power.map { $0 ? "已开启" : "已关闭" } ?? "暂不可用"),
                statusIsWarning: error != nil,
                isOn: pending ?? power ?? false,
                pending: pending != nil,
                disabled: power == nil,
                toggleAccessibility: "\(light.label)开关",
                onToggle: { store.setLight(light, power: $0) }
              ) {
                SymbolBadge(symbol: active ? "lightbulb.fill" : "lightbulb", tone: .warm, size: 34, active: active)
              }
            }
          }
          if hasVirtualDevices {
            if showSectionHeaders { QuickSectionTitle("本机设备") }
            ForEach(store.virtualDevices) { device in
              QuickControlRow(
                title: device.name,
                status: store.status(for: device),
                isOn: store.isActive(device),
                disabled: device == .airConditioner && !store.acCanControl,
                openAccessibility: "打开\(device.name)详情",
                toggleAccessibility: "\(device.name)电源",
                onOpen: { openDevice(device) },
                onToggle: { _ in store.toggle(device) }
              ) {
                DeviceBadge(device: device, size: 34)
              }
            }
          }
          if hasPlugins {
            if showSectionHeaders { QuickSectionTitle("插件") }
            ForEach(store.snapshot.plugins) { instance in
              let power = store.installedPlugin(for: instance)?.package.controls.power?.action
              QuickControlRow(
                title: instance.name,
                status: store.status(for: instance),
                statusIsWarning: store.pluginErrors[instance.id] != nil,
                isOn: store.isActive(plugin: instance),
                disabled: power == nil,
                openAccessibility: "打开\(instance.name)详情",
                toggleAccessibility: "\(instance.name)电源",
                onOpen: { openPlugin(instance.id) },
                onToggle: { _ in if let power { store.send(plugin: instance.id, action: power) } }
              ) {
                PluginInstanceIcon(store: store, instance: instance, size: 34)
              }
            }
          }
        }
        .padding(.trailing, 4)
        .background(
          GeometryReader { proxy in
            Color.clear.preference(key: QuickControlsHeightKey.self, value: proxy.size.height)
          }
        )
      }
      .frame(height: min(380, max(48, measuredHeight > 0 ? measuredHeight : estimatedHeight)))
      .onPreferenceChange(QuickControlsHeightKey.self) { measuredHeight = $0 }
      Divider()
      VStack(alignment: .leading, spacing: 11) {
        Text("显示").font(.caption.weight(.medium)).foregroundStyle(.secondary)
        HomeVisibilityToggle(title: "显示主窗口", symbol: "macwindow",
                             isOn: Binding(get: { presentation.isMainWindowVisible }, set: setMainWindowVisible))
        DesktopCompanionControls(store: store)
      }
      .toggleStyle(.switch).controlSize(.small).font(.callout)
      Divider()
      HStack {
        Button("打开家园", systemImage: "arrow.up.right.square", action: openHome)
          .buttonStyle(.borderless)
        Spacer()
        Button("退出") { NSApp.terminate(nil) }
          .buttonStyle(.borderless).foregroundStyle(.secondary)
      }.font(.callout)
    }
    .padding(18).frame(width: 336)
    .tint(HomeTheme.brand)
  }
}

private struct QuickSectionTitle: View {
  let title: String
  init(_ title: String) { self.title = title }
  var body: some View {
    Text(title)
      .font(.caption.weight(.medium))
      .foregroundStyle(.secondary)
      .padding(.horizontal, 8)
      .padding(.top, 4)
  }
}

private struct QuickControlsHeightKey: PreferenceKey {
  static let defaultValue: CGFloat = 0
  static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
    value = max(value, nextValue())
  }
}
