## 云之彼端 Home 0.2.4

新增 Home Assistant 智能开关灯光控制，并全面打磨 macOS 原生界面与侧栏体验。

- **Home Assistant 智能开关灯光控制**：复用同一 HA 地址的首个空调连接，支持在概览、房间与菜单栏独立开关每路灯光并按 HA 回报实时同步状态；「全部关闭」会同步关闭已绑定且在线的灯光；通过本机偏好 `yun-home:ha-lights:v1` 配置可控开关白名单。
- **统一设备卡片与原生 macOS 视觉打磨**：抽离共享组件与主题样式，统一虚拟设备、HA 真实设备、快捷控制面板及插件市场的卡片交互与视觉层级。
- **全高侧栏工具栏样式**：主窗口采用 unified toolbar 风格，贴合 macOS 原生侧栏 chrome 质感。
- **侧栏底部布局修复**：修复侧栏底部栏遮挡列表项的问题，滚动与点击更可靠。

下载 `YunHome-0.2.4.zip`，解压后替换“应用程序”中的 `YunHome.app`。建议搭配 [CuteAC 0.4.3](https://github.com/YunYouJun/air-conditioner/releases/tag/v0.4.3)。需要 macOS 14 或更高版本。
