import SwiftUI
import HomeCore

/// Shared SF Symbol badge used by devices, plugins, lights, and overview headers.
struct SymbolBadge: View {
  let symbol: String
  var tone: HomeTone? = .brand
  var customTint: Color? = nil
  var size: CGFloat = 42
  var active = true

  @Environment(\.controlActiveState) private var controlActiveState

  private var foreground: Color {
    if let customTint { return active ? customTint : HomeTheme.textSecondary }
    guard active, let tone else { return HomeTheme.textSecondary }
    return tone.text
  }

  private var background: Color {
    if let customTint { return active ? customTint.opacity(0.12) : HomeTheme.surfaceInset }
    guard active, let tone else { return HomeTheme.surfaceInset }
    return tone.soft
  }

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: size * 0.28, style: .continuous)
    Image(systemName: symbol)
      .font(.system(size: size * 0.43, weight: .medium))
      .symbolRenderingMode(.hierarchical)
      .contentTransition(.symbolEffect(.replace))
      .foregroundStyle(foreground)
      .opacity(controlActiveState == .inactive && active ? 0.8 : 1)
      .frame(width: size, height: size)
      .background(background, in: shape)
      .accessibilityHidden(true)
  }
}

/// Shared circular power / action button for device overview tiles.
struct PowerCircleButton: View {
  let active: Bool
  let tone: HomeTone
  var symbol = "power"
  var pending = false
  var disabled = false
  let helpText: String
  let accessibilityText: String
  let action: () -> Void

  @State private var hovered = false
  @Environment(\.controlActiveState) private var controlActiveState
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  private var activeFill: Color {
    controlActiveState == .inactive ? tone.fill.opacity(0.65) : tone.fill
  }

  var body: some View {
    Button(action: action) {
      ZStack {
        if pending {
          ProgressView().controlSize(.mini)
        } else {
          Image(systemName: symbol)
            .font(.system(size: 12, weight: .semibold))
            .foregroundStyle(active ? tone.on : HomeTheme.textSecondary)
            .symbolEffect(.bounce, value: active)
        }
      }
      .frame(width: 30, height: 30)
      .background(active ? activeFill : HomeTheme.surfaceInset, in: Circle())
      .overlay {
        Circle().fill(Color.primary.opacity(hovered && !disabled && !pending ? 0.08 : 0))
      }
      .scaleEffect(hovered && !disabled && !pending && !reduceMotion ? 1.05 : 1)
    }
    .buttonStyle(.plain)
    .disabled(disabled || pending)
    .onHover { hovered = $0 }
    .animation(.easeOut(duration: 0.14), value: hovered)
    .help(helpText)
    .accessibilityLabel(accessibilityText)
  }
}

/// Unified overview grid card shared by virtual devices, HA ACs, HA lights, and plugins.
struct HomeDeviceTile<Icon: View, TitleBadge: View>: View {
  let title: String
  let status: String
  var statusIsWarning = false
  let room: HomeRoom
  let active: Bool
  let tone: HomeTone
  var powerSymbol = "power"
  var powerPending = false
  var powerDisabled = false
  var powerHelp = ""
  var powerAccessibility = ""
  var openAccessibility = ""
  var showsDisclosure = true
  var onOpen: (() -> Void)? = nil
  var onToggle: (() -> Void)? = nil
  @ViewBuilder var icon: Icon
  @ViewBuilder var titleBadge: TitleBadge

  @State private var hovered = false

  private var cardInteractive: Bool {
    onOpen != nil || (onToggle != nil && !powerDisabled && !powerPending)
  }

  private var bodyActionDisabled: Bool {
    onOpen == nil && (onToggle == nil || powerDisabled || powerPending)
  }

  var body: some View {
    HomeCard(accent: active ? tone.fill : nil, interactive: cardInteractive, hovered: hovered) {
      VStack(alignment: .leading, spacing: 17) {
        HStack {
          Button(action: primaryAction) { icon }
            .buttonStyle(.plain)
            .disabled(bodyActionDisabled)
            .accessibilityLabel(primaryAccessibility)
          Spacer()
          if let onToggle {
            PowerCircleButton(
              active: active, tone: tone, symbol: powerSymbol, pending: powerPending,
              disabled: powerDisabled, helpText: powerHelp, accessibilityText: powerAccessibility,
              action: onToggle
            )
          }
        }
        Button(action: primaryAction) {
          VStack(alignment: .leading, spacing: 7) {
            HStack(spacing: 6) {
              Text(title).font(.headline).foregroundStyle(.primary).lineLimit(1)
              titleBadge
            }
            Text(status)
              .font(.subheadline)
              .foregroundStyle(statusIsWarning ? AnyShapeStyle(.orange) : AnyShapeStyle(.secondary))
              .lineLimit(1)
              .contentTransition(.numericText())
            HStack {
              Label(room.name, systemImage: room.symbol)
              Spacer()
              if showsDisclosure {
                Image(systemName: "chevron.right").font(.system(size: 10, weight: .semibold))
              }
            }.font(.caption).foregroundStyle(.tertiary).padding(.top, 7)
          }
          .frame(maxWidth: .infinity, alignment: .leading)
          .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(bodyActionDisabled)
        .accessibilityLabel(primaryAccessibility)
      }
    }
    .onHover { hovered = $0 }
  }

  private func primaryAction() {
    if let onOpen { onOpen() }
    else { onToggle?() }
  }

  private var primaryAccessibility: String {
    if !openAccessibility.isEmpty { return openAccessibility }
    return powerAccessibility.isEmpty ? title : powerAccessibility
  }
}

extension HomeDeviceTile where TitleBadge == EmptyView {
  init(
    title: String,
    status: String,
    statusIsWarning: Bool = false,
    room: HomeRoom,
    active: Bool,
    tone: HomeTone,
    powerSymbol: String = "power",
    powerPending: Bool = false,
    powerDisabled: Bool = false,
    powerHelp: String = "",
    powerAccessibility: String = "",
    openAccessibility: String = "",
    showsDisclosure: Bool = true,
    onOpen: (() -> Void)? = nil,
    onToggle: (() -> Void)? = nil,
    @ViewBuilder icon: () -> Icon
  ) {
    self.init(
      title: title, status: status, statusIsWarning: statusIsWarning, room: room,
      active: active, tone: tone, powerSymbol: powerSymbol, powerPending: powerPending,
      powerDisabled: powerDisabled, powerHelp: powerHelp,
      powerAccessibility: powerAccessibility, openAccessibility: openAccessibility,
      showsDisclosure: showsDisclosure, onOpen: onOpen, onToggle: onToggle,
      icon: icon, titleBadge: { EmptyView() }
    )
  }
}

/// Shared menu-bar popover row with aligned 34x34 leading icon slot and Control Center hover highlight.
struct QuickControlRow<Icon: View>: View {
  let title: String
  let status: String
  var statusIsWarning = false
  let isOn: Bool
  var pending = false
  var disabled = false
  var openAccessibility: String? = nil
  let toggleAccessibility: String
  var onOpen: (() -> Void)? = nil
  let onToggle: (Bool) -> Void
  @ViewBuilder var icon: Icon

  @State private var hovered = false

  private var labelContent: some View {
    HStack(spacing: 10) {
      icon.frame(width: 34, height: 34)
      VStack(alignment: .leading, spacing: 3) {
        Text(title).font(.callout.weight(.medium)).foregroundStyle(.primary).lineLimit(1)
        Text(status)
          .font(.caption)
          .foregroundStyle(statusIsWarning ? AnyShapeStyle(.orange) : AnyShapeStyle(.secondary))
          .lineLimit(1).truncationMode(.tail)
          .contentTransition(.numericText())
      }
      Spacer(minLength: 0)
    }
    .contentShape(Rectangle())
  }

  var body: some View {
    HStack(spacing: 10) {
      if let onOpen {
        Button(action: onOpen) { labelContent }
          .buttonStyle(.plain)
          .accessibilityLabel(openAccessibility ?? "打开\(title)详情")
      } else {
        labelContent
      }
      if pending {
        ProgressView().controlSize(.mini)
      }
      Toggle(title, isOn: Binding(get: { isOn }, set: onToggle))
        .labelsHidden()
        .toggleStyle(.switch)
        .controlSize(.small)
        .disabled(disabled || pending)
        .accessibilityLabel(toggleAccessibility)
    }
    .padding(.horizontal, 8)
    .padding(.vertical, 6)
    .background(Color.primary.opacity(hovered ? 0.06 : 0),
                in: RoundedRectangle(cornerRadius: 10, style: .continuous))
    .onHover { hovered = $0 }
    .animation(.easeOut(duration: 0.12), value: hovered)
  }
}

/// 6pt running indicator dot for sidebar navigation rows.
struct ActiveStatusDot: View {
  let color: Color
  @Environment(\.controlActiveState) private var controlActiveState

  var body: some View {
    Circle()
      .fill(color)
      .opacity(controlActiveState == .inactive ? 0.55 : 1)
      .frame(width: 6, height: 6)
      .accessibilityLabel("正在运行")
  }
}

/// Shared header for virtual, real, and plugin device detail pages.
struct DeviceDetailHeader<Icon: View, Trailing: View>: View {
  let title: String
  let status: String
  @ViewBuilder var icon: Icon
  @ViewBuilder var trailing: Trailing

  var body: some View {
    HStack(spacing: 14) {
      icon
      VStack(alignment: .leading, spacing: 6) {
        Text(title).font(.title2.weight(.semibold))
        Text(status).foregroundStyle(.secondary).contentTransition(.numericText())
      }
      Spacer()
      trailing
    }
  }
}

/// Shared 3D preview stage container with continuous corner geometry and specular edge.
struct HomeStageCard<Content: View>: View {
  @ViewBuilder var content: Content
  @Environment(\.colorScheme) private var colorScheme

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: HomeTheme.cornerRadius, style: .continuous)
    content
      .padding(16)
      .background(HomeTheme.modelBackground, in: shape)
      .overlay {
        shape.strokeBorder(
          LinearGradient(stops: [
            .init(color: .white.opacity(colorScheme == .dark ? 0.10 : 0.75), location: 0),
            .init(color: .clear, location: 0.3),
          ], startPoint: .top, endPoint: .bottom),
          lineWidth: 0.75
        )
      }
      .overlay { shape.strokeBorder(HomeTheme.edge, lineWidth: 1) }
  }
}

/// Shared inline warning message with triangle glyph.
struct InlineWarning: View {
  let message: String
  var body: some View {
    Label(message, systemImage: "exclamationmark.triangle")
      .font(.caption)
      .foregroundStyle(.orange)
  }
}
