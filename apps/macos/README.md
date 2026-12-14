# 云之彼端 · Yun Home for macOS

原生 Home App，把云空调的桌面体验扩展为整个家园。需要 macOS 14+、Swift 6 / Xcode。

```bash
# 在 home 仓库根目录运行
pnpm macos:dev
pnpm macos:test
pnpm macos:build
open apps/macos/build/YunHome.app
```

也可直接运行 `./script/build_and_run.sh --verify`、`swift test --package-path apps/macos` 和 `bash apps/macos/scripts/bundle.sh`，不需要安装 Node 依赖。开发入口会构建 debug App bundle 并启动；发布打包仍默认使用 release。Codex 的 Run 按钮也使用此入口。

## 当前功能

- 统一主窗口：系统侧栏、紧凑工具栏、设备卡片、分组设置和自适应深浅色外观；全家概览、房间和设备详情共享导航，设备可以重新分配房间。
- 六类本机虚拟设备：空调冷暖与 16–31°C 调温；风扇风速、摇头、定时；扫地机器人清扫 / 暂停 / 回充状态模拟；暖手宝三档与定时；电视通过 AVPlayer 播放 HTTPS 视频、调节音量和静音；床头小夜灯暖光开关。
- 菜单栏托盘：左键打开六类设备快捷控制，支持切换主窗口、桌面空调、桌面遥控器和配件置顶；点击设备进入详情。右键打开带勾选状态的原生菜单。在设置中可关闭或恢复菜单栏图标，偏好会自动保存。
- 快捷键：`⌘⇧K` 打开快捷控制、`⌘0` 恢复主窗口、`⌘,` 打开设置、`⌘W` 关闭窗口。隐藏菜单栏图标后，快捷控制会从主窗口打开；关闭主窗口后仍可从 Dock 恢复应用。通过菜单或快捷控制中的“退出”结束应用。
- 桌面空调：复用 CuteAC 的 3D 模型、导风板、温度显示和冷暖出风效果；拖动移动，双击开关，右键隐藏或切换置顶。
- 虚拟设备室温：把这台 Mac 当作空调所在的房间。空调显示窗右上角显示 CPU/SoC 温度，风速条和出风动画跟随风扇负载，空调详情页显示温度、风扇转速和 macOS 散热状态。只读，不需要 root；只在主窗口、快捷控制或桌面空调可见时每 3 秒采样一次。
- 三维遥控器：原创圆角白色 USDZ 模型，LCD 同步显示温度、模式和连接状态；电源、升温、降温、冷暖切换四个按钮支持按压反馈，拖出按钮会取消操作。空调详情页可直接操作，也可独立显示在桌面，拖动机身移动，右键置顶或隐藏。
- 所有原生入口共享一个 `HomeStore`，状态和房间分配自动保存在本机 UserDefaults；桌面挂件的位置与显示偏好也会保存。
- 定时器按绝对时间运行，只在最近的截止时间唤醒一次；应用启动、唤醒、重新激活时也会检查到期时间。应用退出时无法执行定时操作，再次启动时补齐本机状态。
- 电视离开详情页或退出应用会暂停。菜单栏的电视开关只控制电源；播放在电视详情页进行。清扫进度、电量与回充均为虚拟体验，不能当作真实设备数据。

空调支持批量绑定 Home Assistant：在空调详情或设置中填写 HA 地址与长期访问令牌，测试连接、勾选一个或多个 `climate.*` 实体并保存。可主动查找本机及局域网中的 HA；令牌按地址存 Keychain，绑定记录仅包含地址、实体 ID、名称与本机房间。温度范围和步进以 HA 回报为准，支持 0.5°C 等小数步进。旧版 HA 缺少实体温标时读取系统温标，未知或华氏温标禁用控制。

智能开关灯光复用同一 HA 地址的首个空调连接。概览、房间和菜单栏可以单独控制每一路，按 HA 回报更新状态。“全部关闭”也会关闭已绑定且在线的灯。移除该地址最后一台空调后，灯光入口会隐藏。

本机偏好 `yun-home:ha-lights:v1` 存储 JSON 数组的 UTF-8 Data。每一路单独配置，例如 `{"endpoint":"http://127.0.0.1:8123","entityID":"switch.example_left","name":"左灯","room":"living-room"}`。自定义房间使用 `room:房间名`。只填实际控制灯光的开关，避免把面板设置加入全屋关闭操作。配置在启动时加载，应用内尚无灯光绑定编辑器。

每台真实空调有独立卡片、连接、待发指令和确认状态。房间默认沿用 HA 分区，可改为现有房间或新建名称；不会写回米家或 HA。侧栏和概览按房间过滤，菜单栏可分别控制，桌面配件跟随“当前空调”并显示目标名称。真实设备室温取自所选空调的 `current_temperature`，不显示 Mac CPU 温度。

断线时取消待发操作并禁用控制，重连只读取状态。单台解绑保留同一 HA 的其余绑定与令牌；删除 HA 令牌会断开该地址的全部设备。全屋关闭会分别向各台可控空调发送关闭指令。HA 服务调用成功后仍需状态确认，超时会重新读取并显示不确定结果。

`yun-home:ha-devices:v2` 保存多设备记录，`yun-home:ha-selected:v2` 保存当前目标；原有 `yun-home:ha-binding:v1` 单台记录自动迁移。三个默认房间的存档 ID 不变，自定义房间也以字符串保存。

正常启动和修改绑定时，Home 同时发布不含令牌的 `~/Library/Application Support/YunHome/ha-bindings.json`，供 CuteAC 原生 App 读取。CuteAC 复用现有钥匙串令牌和房间映射，两个 App 各自选择当前空调；启动 Home 一次即可发布原有绑定。演示模式不会写共享目录。详见 [HomeDeviceKit 共享约定](../../packages/home-device-kit/README.md#home-与-cuteac-共用绑定)。

同一 App 会话中，同一 HA 地址的空调共用一次钥匙串读取；取消授权后，点击“重新连接”再试，不会按设备连续询问。无需删除已有绑定或重新登录米家。

要减少升级后的再次授权，用固定 Developer ID 身份打包，例如 `CODE_SIGN_IDENTITY='Developer ID Application: Your Name (TEAMID)' bash apps/macos/scripts/bundle.sh`（仓库根目录）。本地或 PR 构建未设置此变量时使用 ad-hoc 签名；main CI 与正式发布强制导入并验证同一 Developer ID，签名配置缺失时直接失败。两仓库的 Secrets、身份变量和临时钥匙串清理见 [发布签名配置](docs/release-signing.md)。首次从 ad-hoc 切换时可能需要对两款 App 分别选择“始终允许”；这不改变 HA 令牌和绑定。固定签名与公证是不同步骤，本脚本不执行公证。

本版不包含原生账号登录、CloudBase 同步、完整房屋布局编辑或 WidgetKit。原生存档与浏览器存档独立。已用本机 HA 与三台真实小米空调验证绑定、分区和状态读取，并按授权完成次卧开关、调温及 CuteAC → Home 状态同步，测试后恢复原设置。详见[联调记录](../../docs/home-assistant-validation.md)。

本地构建默认为 ad-hoc 签名；main CI 与 0.2.2 起的正式发布使用 Developer ID 签名，0.2.2 之后的正式发布还会经 Apple 公证并装订票据。

应用的中文显示名与短名称统一为“云之彼端”；构建产物仍为 `YunHome.app`，可执行文件、bundle ID 和存档键保持原值，以保留现有偏好及钥匙串绑定。

## 发布与更新

打包显式使用 Xcode 构建后端，让 SwiftPM 资源从 App 的 `Contents/Resources` 加载。运行 `python3 apps/macos/scripts/verify-bundle.py` 可验证安装包：脚本复制 App 到独立目录、临时隐藏 `.build`、以隔离演示模式启动，确认首页与市场截图生成并恢复构建缓存。请在其他构建和测试结束后运行；CI 和发布流程均包含此检查。

- **版本号**：`apps/macos/VERSION`，`scripts/bundle.sh` 把它写进 `CFBundleShortVersionString`。
- **发布**：改好 `VERSION` 后推送 `macos-v<版本>` 标签（例如 `macos-v0.2.0`），[macOS Release 工作流](../../.github/workflows/macos-release.yml)会测试、打包，把 `YunHome-<版本>.zip` 上传到同名 GitHub Release。发布包使用 Developer ID 签名并开启 Hardened Runtime，工作流随后用 `scripts/notarize.sh` 提交 Apple 公证并装订票据，下载后可直接打开。0.2.2 及更早的包未经公证，系统提示无法验证时需在“隐私与安全性”中确认来源。本地公证见[发布签名配置](docs/release-signing.md#notarization)。
- **检查更新**：每天最多查询一次 GitHub Releases 中 `macos-v*` 的最新稳定版（来自 air-conditioner 仓库的 `ReleaseCheck`，与 CuteAC 共用；API 被限流时改读 `releases/latest` 页面）。有新版本时，菜单栏右键菜单出现“下载新版本”，设置的“软件更新”里可以关闭自动检查或手动检查，应用菜单里也有“检查更新…”。只读取公开的发布信息；`--demo`、`--capture` 和 `swift run` 不检查。
- **插件更新**：精选插件随 App 打包，所以 App 升级后启动时会把已安装的市场插件和内置 `catalog.json` 比较。判断依据是包内容，不是版本号：同版本重新构建的包也算更新，旧版本不会覆盖新版本，从文件安装的插件不会被市场包替换。没有新增权限的更新直接安装；新增权限的（例如空调插件新增 `sensor:thermal`）会在插件详情页显示“有新版本”和要新增的权限，用户点“允许并更新”后才安装，家电市场的卡片上也会标“有更新”。设备和状态保留，只替换插件文件。

## 设备插件

原生客户端可以安装第三方设备插件，空调插件 `fun.yunle.air-conditioner` 是第一个。侧栏“家电市场”列出经审核的精选插件，也可以“从文件安装” `.yunplugin` 包（标记为未认证并在安装前提示）。

- **包格式**：`.yunplugin` 是只含 `manifest.json`、`state.js`、`controls.json` 三个文件的 zip，清单与 Web 家电市场共用。`state.js` 导出 `globalThis.plugin = { create, normalize, isAction, reduce, present }`，全部为 JSON 进、JSON 出的纯函数。
- **进程外沙箱**：插件脚本运行在随 App 打包的 `YunHomePluginHost` 进程里，每个插件独占一个 JavaScriptCore 虚拟机，没有定时器、网络、文件、模块或 `console`。每次调用 250 ms 超时，超时即结束宿主进程并在下次调用时自动重启；同一插件连续出错 3 次后停用，重新安装可恢复。插件无法拖慢或拖垮主 App。
- **原生渲染**：插件不提供界面代码，只用 `controls.json` 描述电源、表盘、步进、分段、滑杆等控件，App 用 SwiftUI 原生组件绘制。渲染只读取缓存的状态与展示信息，只有用户操作时才调用一次插件。同一设备的操作按顺序执行，快速连点不会互相覆盖。
- **宿主能力**：插件可在清单中请求宿主渲染器，例如 `renderer: "cute-ac-3d"` 复用现有 RealityKit 空调模型。权限白名单与 Web 一致，安装前逐条以中文说明。
- **室温权限 `sensor:thermal`（仅官方插件）**：获得授权的插件在 `present(state, context)` 和 `reduce` 的 `context.room` 里收到 `{ celsius?, thermalState, fanRPM?, windLevel }`，`cute-ac-3d` 渲染器也会显示室温。只有**官方插件**会获得授权：从家电市场安装、SHA-256 与 `catalog.json` 一致，且 id 以 `fun.yunle.` 开头。从文件安装的包，或其他作者的认证插件，即使在清单里申请了也不会获得，插件详情页会标注“仅官方插件，未授予”。`InstalledPlugin.grants(_:)` 是唯一的判断入口。
- **安装与存档**：精选插件随 App 打包在 `Resources/Plugins`，安装时校验 `catalog.json` 中的 SHA-256；安装目录为 `~/Library/Application Support/YunHome/Plugins/<id>/`。插件设备保存在家园存档 `version: 2` 的 `plugins` 字段，v1 存档自动迁移。
- **应用图标**：清单和 `catalog.json` 可带 `appIcon`，格式与 Web 的 `devices/icon.ts` 相同（64×64 画布、双色背景、有限的形状 / 颜色令牌 / 变换 / 动效）。`PluginIcon` 解码时按 Web 的 `normalizePluginIcon` 校验并丢弃不支持的值，`PluginIconView` 用 `Canvas` 绘制，动效只在设备运行时播放并遵守“减弱动态效果”。没有图标时回退到 `symbol` + `tint`；精选插件的包里没有图标时使用 `catalog.json` 中审核过的图标。
- **云端风扇**：`fun.yunle.electric-fan` 的沙箱包源码在 `PluginSources/electric-fan/`，用 `bash apps/macos/scripts/pack-plugin.sh apps/macos/PluginSources/electric-fan apps/macos/Sources/YunHome/Resources/Plugins/electric-fan.yunplugin` 可复现打包，并把输出的 SHA-256 写入 `catalog.json`。
- **更新精选插件**：在 air-conditioner 仓库运行 `pnpm -C packages/home-plugin build`（构建可复现），把 `dist/air-conditioner.yunplugin` 复制到 `Sources/YunHome/Resources/Plugins/` 与两个测试的 `Fixtures/`，并更新 `catalog.json` 的版本和 SHA-256。

## 结构与共享约定

```text
Sources/
  HomePlugins/           # 插件清单与控件校验、安装器、宿主协议与客户端
  YunHomePluginHost/     # 运行插件脚本的沙箱进程（JavaScriptCore）
  HomeCore/              # Codable 状态、动作规则、房间、本机存档、插件设备
  YunHome/
    AirConditioner/      # RealityKit 渲染器；模型、显示窗贴图和出风层来自 CuteACKit
    HomeWindow.swift     # 全家、房间、设置
    DeviceDetail.swift   # 五类原生设备控制
    QuickControls.swift  # 菜单栏快捷控制
    DesktopAC.swift      # 桌面挂件
    DesktopRemote.swift  # 独立遥控器窗口
    Plugins/             # 家电市场、插件设备卡片与声明式控件渲染
Tests/HomePluginsTests/  # 清单、安装校验、沙箱、超时看门狗与空调插件契约测试
Tests/HomeCoreTests/     # 状态契约、持久化、定时、异常存档与插件设备测试
Tests/YunHomeTests/      # USDZ 部件、显示材质、导风板动画终态与相机交互测试
```

`HomeCore` 的设备标识、字段和动作语义对齐仓库根目录的 `types/device.ts` / `utils/device.ts`。目前 Swift 与 TypeScript 各自实现，通过契约测试维护一致性；没有将 JavaScript runtime 嵌入原生进程。原生全家存档封装和日期编码是本机格式，不能直接上传成 Web 的云记录。

空调本身的原生代码来自 air-conditioner 仓库的 Swift 包 [CuteACKit](https://github.com/YunYouJun/air-conditioner/tree/main/apps/macos#共享包-cuteackit)，在 `Package.swift` 中按提交固定版本：`CuteACCore` 提供 `ACState` / `ACMode` 和室温读数（`HomeCore` 重新导出），`CuteACKit` 提供 `CuteAC.usdz`、Digital-7 字体、显示窗贴图、配色和出风层。CuteAC 菜单栏应用用的是同一份代码。升级时把 `revision` 改成 air-conditioner 的新提交。

三维空调使用 RealityKit，加载 CuteACKit 中的 `CuteAC.usdz`，保留导风板枢轴、Digital-7 温度贴图、冷暖指示灯、开机弹跳、拖动旋转与滚轮缩放。通过 `NSViewRepresentable` 包装 `ARView`，继续支持 macOS 14；模型异步加载，加载错误会显示在预览区域。冷暖出风由 CuteACKit 的 Core Animation 层绘制，设备状态仍由 `HomeCore` 管理。

状态、视角或尺寸变化时才创建 RealityKit 视图；动画结束后截取透明快照并释放渲染视图，静止时显示快照，避免隐藏 `ARView` 后仍持续渲染。窗口不可见或离开详情页时结束三维动画并移除出风动画，再次显示时按最新状态恢复。模型测试需要 Metal 设备，在没有 Metal 的 CI 主机上会跳过。

空调与遥控器共用按需渲染队列，同一时刻仅保留一个活动的 `ARView`，避免多个 macOS RealityKit 视图的相机和快照互相干扰。按钮命中区域由实际模型和相机投影计算，静止时无须恢复渲染循环。遥控器命令通过 `HomeStore` 执行，遵守虚拟空调温度范围，以及 Home Assistant 的能力、温度步长和连接状态；不可用的按钮会变暗并禁用。四个按钮也向辅助功能暴露标准按键操作。

遥控器的原创建模脚本在 `Model/build_ac_remote.py`，仅需 Python 3 和 macOS 的 `usdcat` / `usdzip`，可重新生成约 14 KB 的 `Resources/ACRemote.usdz`：

```bash
python3 apps/macos/Model/build_ac_remote.py
```

模型保留独立按钮枢轴和屏幕 UV，无额外纹理下载或三维运行时依赖；LCD 和品牌文字在应用中生成。

HA 连接实现位于仓库的独立 [HomeDeviceKit](../../packages/home-device-kit/README.md)，通过根目录 Swift Package 导出，不依赖 HomeCore 或 Home 界面。air-conditioner 原生 App 已导入同一模块，读取 Home 发布的绑定目录。路线比较见 [原生设备接入](../../docs/native-device-connections.md)。

下一阶段接入云端时，需要为原生客户端单独注册 OAuth / PKCE 回调和登录会话；Web 端的 `home-web` 重定向注册与 CloudBase 浏览器会话不能直接复用。HA 令牌仅保存在 Keychain，并继续保持“云端快照不自动发设备指令”的规则。

## 来源

空调原生渲染、USDZ 模型与 Digital-7 字体参考并移植自 [YunYouJun/air-conditioner](https://github.com/YunYouJun/air-conditioner/tree/983960fd642a1edde3baf0278f8255326d6b3aee/apps/macos)。代码采用 MIT 授权，原始许可随资源一起打包在 `Resources/AirConditioner-LICENSE.txt`；新增 App 的状态和窗口由本仓库维护，构建不依赖相邻仓库。

Digital-7 字体沿用上游资源，上游注明仅限个人免费使用，公开商业分发前需确认字体授权。

实现参考：[Apple NavigationSplitView](https://developer.apple.com/documentation/swiftui/navigationsplitview)、[Apple RealityKit](https://developer.apple.com/documentation/realitykit)、[Apple ARView](https://developer.apple.com/documentation/realitykit/arview)。

## 验证与截图

```bash
swift test
swift test --package-path apps/macos
bash apps/macos/scripts/bundle.sh
apps/macos/build/YunHome.app/Contents/MacOS/YunHome --capture /tmp/yun-home-preview
```

`--demo` 和 `--capture <目录>` 使用单独的演示存档，不更改常用家园；添加 `--appearance light` 或 `--appearance dark` 可单独检查应用外观，不更改系统外观设置。截图模式打开主窗口并导出 `home.png` 后退出；演示模式供手动检查房间切换、设备控制、菜单栏和桌面挂件。
