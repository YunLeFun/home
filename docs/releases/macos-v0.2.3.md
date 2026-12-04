## 云之彼端 Home 0.2.3

完善 macOS 端设备与插件体验，并首次提供经过 Apple 公证与装订票据的正式安装包。

- **新增床头小夜灯（`night-light`）**：原生端与 Web 端对齐至六类虚拟设备，支持详情控制、菜单栏快捷开关、卧室默认分配、一键全关及旧存档自动兼容。
- **电视默认演示源同步**：默认视频源更新为与 Web 端一致的 MDN 示例视频，旧存档中的历史默认链接会自动迁移。
- **升级 CuteAC 共享包至 `0.4.3`**：同步最新空调渲染器、状态与室温体验。
- **云端风扇插件 ID 迁移**：家电市场中的风扇插件标识统一为 `fun.yunle.electric-fan`。
- **交互稳定性修复**：修复演示与多设备场景下的设备控制同步问题，提升主窗口、菜单栏与桌面挂件操作可靠性。
- **Apple 公证与装订**：正式发布包使用 Developer ID 签名（开启 Hardened Runtime）并完成 Apple 公证与票据装订，下载后可直接打开。

下载 `YunHome-0.2.3.zip`，解压后替换“应用程序”中的 `YunHome.app`。建议搭配 [CuteAC 0.4.3](https://github.com/YunYouJun/air-conditioner/releases/tag/v0.4.3)。需要 macOS 14 或更高版本。
