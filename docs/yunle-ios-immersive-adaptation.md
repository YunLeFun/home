# 云乐坊 App（iOS / Android）沉浸式适配规范

本文沉淀自 `YunLeFun/home`（3D 家园及小云沉浸式漫游）的实践，面向云乐坊生态内所有 Web、3D、交互类微应用，提供可复用的宿主容器适配策略、布局规范、交互准则与验收清单。

## 1. 宿主容器契约（`window.ylf`）

微应用在普通浏览器与 SSR 环境中必须可正常运行；仅当检测到 `window.ylf?.inYunleApp` 为真时启用原生桥接能力。

| 接口 / 字段 | 用途 | 降级策略 |
| --- | --- | --- |
| `getEnv()` | 读取 `platform`、`displayMode`（`immersive` / `titlebar`）、`titleBarVisible`、`capsuleVisible`、`capabilities`（细粒度原生 UI 能力位）、`safeAreaInsets`、`capsuleRect` | 读取失败时保留默认安全区（`env(safe-area-inset-*)`），仅标记 `inApp = true` |
| `canIUse(method)` | 在调用 `haptic`、`setClipboard` 等可选能力前探测可用性并缓存结果 | 不支持时静默 no-op 或回退 Web API |
| `setAppNavigation(config)` | iOS v8 起可声明标题、标签、菜单，v9 可附加标题操作、房间和场景工具栏 | 只在返回 `true` 后隐藏对应 Web 控件，附加栏被拒时重试基础配置 |
| `setAppPanel(config)` | iOS v9 起可声明当前标签的按钮、分段选择和滑杆 | 返回失败时移除旧面板并显示网页面板 |
| `showActionSheet(config)` | iOS 零坐标原生底部操作表（`UIAlertController.actionSheet`） | 不可用或被拒时返回 `undefined`，回退 Web `<dialog>` |
| `showConfirm(config)` | iOS 零坐标原生确认弹窗（`UIAlertController.alert`） | 不可用或被拒时返回 `null`，回退 Web `<dialog>` |
| `hideTitleBar()` / `showTitleBar()` | 在 `displayMode === 'titlebar'` 下按需临时隐藏/恢复原生导航栏 | 必须幂等封装；仅在状态确实变化时调用，异常静默吞掉 |
| `haptic(style)` | 提供 `light` / `medium` / `heavy` / `success` 原生触感反馈 | 普通浏览器静默忽略 |
| `setClipboard(text)` | WKWebView 限制 Web Clipboard API 时的剪贴板兜底 | 先尝试 `navigator.clipboard.writeText`，失败再调用桥接 |

参考实现：[composables/yunle-host.ts](../composables/yunle-host.ts)。

### 其他 Vue 应用如何复用

`YunLeFun/design` 的 `@yunlefun/vue@^0.14.0`（搭配 `@yunlefun/ui@^0.6.0`）已发布至 npm：`0.13.0` 新增零坐标浮层与 `capabilities` 协商（配套云乐坊 iOS TestFlight `0.2.0 (41)`），`0.14.0` 与 iOS `0.2.0 (42)` 配合，新增固定栏语义停靠 `placement="top" | "bottom"`（能力位 `native.bar.placement`）与 `headless` 模式。五个声明式组件为 `YlfNativeNavigation`、`YlfNativeBar`、`YlfNativePanel`、`YlfNativeActionSheet`、`YlfNativeConfirm`（完整架构、15 项能力位表与云简历 Web Resume 样板见 [渐进式原生 UI 指南](https://design.yunle.fun/guide/native-ui)），示例位于该仓库的 `packages/vue/components/native-navigation/demo.vue`。Nuxt 可注册 `@yunlefun/vue/nuxt`，普通 Vue 项目从 `@yunlefun/vue/components/YlfNativeNavigation.vue` 等子路径导入。

按模块收益选配原生组件，不强求全量映射：推荐默认接入 `YlfNativeNavigation`（深色模式对齐 `html.dark.ylf-native-nav` `#000000` 底色）、`@yunlefun/auth/host` 原地 PKCE 登录（`requestWebsiteLogin` + `ylf:identityChanged` 去重同步）以及可选零坐标浮层（`YlfNativeConfirm` / `YlfNativeActionSheet`）。高频编辑器工具栏、富视觉弹窗和 3D / Canvas 画布保留 Web；而云居等 3D / WebGL 应用中，`YlfNativeBar` / `YlfNativePanel` 依然具备高帧率收益。

一个页面只保留一个导航管理者。家园复用 [homeNavigation](../utils/home-navigation.ts) 生成的 `nav` 和 [lightsPanel](../utils/home-panels.ts) 生成的 `lights`。下面展示已有声明与组件的对应关系。房间列表使用稳定的 `id` 与短标题 `title`。

```vue
<template>
  <YlfNativeNavigation
    v-model="tab" :title="nav.title" :tabs="nav.tabs" :menu="nav.menu"
    :appearance="nav.appearance" :enabled="!editing" @menu="handleMenu"
  >
    <YlfNativeBar v-model="room" placement="top" label="房间" :items="rooms" />
    <HomeScene :room="room" />
    <YlfNativePanel
      :tab="lights.payload.id" :title="lights.payload.title"
      :subtitle="lights.payload.subtitle" :sections="lights.payload.sections"
      @change="event => lights.receive({ ...event, panel: lights.payload.id })"
      @dismiss="lights.receive({ kind: 'dismiss', panel: lights.payload.id })"
    />
  </YlfNativeNavigation>
</template>
```

固定栏用 `placement="top"` 或 `placement="bottom"`。宿主完成安全区、横竖屏排版，网页只提交内容变化。省略 `placement` 时才使用兼容的 DOM 测量模式。导航需要 2 至 5 个标签，面板的 `tab` 要与当前标签匹配。v9 支持操作、选择和滑块。开发版 v10 还支持开关、只读信息、进度和文本提交。遇到当前版本不支持的行时，整个面板保留 Web 交互。

[HomeNativeControls](../components/home/HomeNativeControls.vue) 在受信任的移动 iOS 页面按需加载。`headless` 模式沿用本项目的 Web 回退，按各个组件的 `native` 回执切换。新项目可直接使用默认 Web 组件，如上例所示。不要在页面同时使用两套 JSAPI 写入逻辑。

### 家园首页的原生渲染范围

3D 模型、相机、设备状态与操作逻辑都在 Web。移动端进入家园、3D 加载完成后，页面在授信的 iOS 标题栏容器中探测能力。桥接协议版本和配置格式版本分开演进，当前两种配置的 `version` 都是 `1`。

| 环境 | 导航与面板 |
| --- | --- |
| iOS 能力位协商（TestFlight 0.2.0 (41)+） | `getEnv().capabilities` 明确授权导航、栏、行类型和弹窗。旧版协议按已有能力回退。 |
| iOS v9 且支持 `native.bar.placement` | 导航、固定场景工具、默认户型的标题和房间栏可由宿主排版。分区灯光、模拟设备列表和本地快捷操作在完整支持时使用原生面板 |
| iOS v9 缺少语义布局 | 仍可接管导航和支持的面板，固定栏回退到 Web |
| iOS JSAPI v8 | 标题、应用菜单、底部标签由宿主呈现。房间、场景操作和面板由页面呈现 |
| 浏览器、Android、非授信页面、旧版或沉浸模式 | 页面保留完整导航与面板 |

- 当前户型的“标题 + 房间”在横屏共用一行，需同时支持两种原生栏。自定义户型、数量徽标、“家的足迹”的户型缩略图和面积继续用 Web。旋转时不经 JS 报告坐标。
- `ylf:navigation` 只接受当前标签、菜单、标题操作、房间和工具栏中声明过的 ID。`ylf:panel` 只接受当前标签对应面板的行与选项，亮度值须在 10–100 之间且为 5 的倍数。操作仍进入原有状态更新函数。
- 涉及真实设备控制、授权、账号或布局表单时，沿用 Web 的权限与确认流程。自定义户型名、本机模型名、设备凭证、跳转地址和函数不进入面板描述。主卧视角、漫游摇杆和模型上的设备热点属于场景本身。
- 离开首页、进入编辑或漫游、打开模态对话框时移除原生控件。主动隐藏标题栏前等待 `setAppNavigation(null)` 完成。恢复标题栏或从页面缓存返回时重新探测。导航与面板串行写入，旧应答不能覆盖新状态。

实现入口见 [声明与事件过滤](../utils/home-navigation.ts)、[面板与灯光控制](../utils/home-panels.ts)、[快捷控制](../utils/home-device-panel.ts)、[宿主同步](../components/home/HomeNativeControls.vue) 和 [交互测试](../tests/home-navigation.test.ts)。

### 根节点状态标记

初始化 `getEnv()` 以及监听 `resize` / `orientationchange` 后，统一把宿主状态写到 `document.documentElement`：

- `data-yunle-app="ios" | "android"`（仅宿主内存在）
- `data-yunle-display="immersive" | "titlebar"`
- `--app-safe-top` / `--app-safe-bottom` / `--app-safe-left` / `--app-safe-right`（像素整数）
- `--app-capsule-right`（右上角悬浮胶囊所需右避让宽度，仅当 `titleBarVisible === false && capsuleVisible === true` 且胶囊位于右上区域时生效）
- `--app-floating-bottom` 记录 iOS 临时隐藏标题栏后两侧悬浮按钮的下边缘。进入散步时将退出按钮和工具栏放在该位置下方，避免误触左侧的收起按钮。

### 通用云应用直达链接

通过扫码、分享卡片或系统相机拉起云乐坊 App 内指定子路径（例如家园 `/ha` 配对流程）时，统一使用已部署 `applinks:apps.yunle.fun` 的通用链接格式：

```text
https://apps.yunle.fun/app/<marketShortName>?path=<URLEncodedRelativePath>
```

敏感配对参数仅允许放在 `#fragment`（不会发往服务端）；目标页读取后应立即调用 `history.replaceState` 清除地址栏 hash。

## 2. CSS Token 与安全区规范

1. 在 `nuxt.config.ts` / HTML meta 中开启 `viewport-fit=cover`。
2. 在全局 CSS 变量中建立统一安全区别名，业务组件只消费 `--safe-*`，不要直接散落 `env()` 或硬编码像素：

```css
:root {
  --safe-top: var(--app-safe-top, env(safe-area-inset-top, 0px));
  --safe-bottom: var(--app-safe-bottom, env(safe-area-inset-bottom, 0px));
  --safe-left: var(--app-safe-left, env(safe-area-inset-left, 0px));
  --safe-right: var(--app-safe-right, env(safe-area-inset-right, 0px));
}
```

3. 高度使用 `100dvh` / `100dvw` 替代 `100vh` / `100vw`，避免 iOS 工具栏伸缩导致的裁切或底部留白。
4. 右上角工具栏同时避让安全区与原生胶囊：

```css
top: calc(10px + var(--safe-top));
right: max(12px, var(--safe-right), var(--app-capsule-right, 0px));
```

5. 胶囊避让计算规则（参考 [`computeCapsuleClearance`](../composables/yunle-host.ts)）：
   - `titleBarVisible === true` 或 `capsuleVisible === false` → `0px`
   - 胶囊 `y >= -4 && y < 120` 且 `x > viewportWidth * 0.45` → `viewportWidth - rect.x + 8`

## 3. 展示模式与「临时沉浸式」生命周期

| 场景 | `titlebar` 模式 | `immersive` 模式 |
| --- | --- | --- |
| 常规浏览页 | 保留原生导航栏，折叠 Web 端重复品牌/标题 | 显示紧凑 Web 顶栏，右侧留出 `--app-capsule-right` |
| 进入全屏任务/漫游（如小云散步） | 调用 `setTitleBarVisible(false)` 临时隐藏原生标题栏，记录 `hidTitleBarForWalk = true` | 保持沉浸式，隐藏外围 Web 栏位，画布铺满 `100dvw × 100dvh` |
| 退出全屏任务 / 切换编辑态 / 页面卸载 | 仅当 `hidTitleBarForWalk === true` 时恢复 `setTitleBarVisible(true)` | 恢复外围栏位，保留宿主原本的沉浸式状态 |

> **原则**：谁隐藏谁恢复。不要在原本就是 `immersive` 的页面退出时强行调用 `showTitleBar()`，也不要在组件卸载时忘记恢复标题栏。

参考实现：[components/home/HomeExperience.vue](../components/home/HomeExperience.vue)。

## 4. 三端布局矩阵与双手操控规范

| 环境 | 画布范围 | 导航/退出入口 | 摇杆与主动作 | 提示文案 |
| --- | --- | --- | --- | --- |
| 桌面浏览器（`> 720px`，非 App） | 常规卡片区域 | 顶部/右下场景栏「散步中」按钮或 `Esc` | 摇杆与「跳 / 互动」并排靠左下，避免遮挡右下操作栏 | 显示精简键盘提示条 |
| 移动 Web（`<= 720px`） | 进入散步时 `position: fixed; inset: 0` 铺满 `100dvw × 100dvh` | 左上角显式「退出」胶囊按钮 | **左手左下摇杆 + 右手右下主动作**（`>= 44×44px`） | 隐藏键盘提示，释放视野 |
| 云乐坊 App（`html[data-yunle-app]`，含 iPad / 横屏） | 同上，叠加 `--safe-*` 与 `--app-capsule-right` | 左上角显式「退出」胶囊，避让 `--safe-left` / `--safe-top` | **左手左下摇杆 + 右手右下主动作**，避让 Home Indicator 与刘海 | 隐藏键盘提示 |

### 触控与 iOS WebView 体验要点

- **画布手势防滚动**：3D / Canvas 容器与摇杆均设置 `touch-action: none` + `user-select: none` + `-webkit-touch-callout: none`；拖拽摇杆使用 `setPointerCapture` 防止手指滑出圆盘断触。
- **可点击按钮防误触**：进入/退出全屏、跳跃、互动等按钮设置 `touch-action: manipulation` 和 `@pointerdown.stop`，避免触发画布拖拽或 300ms 延迟。
- **触控热区**：移动端主操作按钮最小 `44×44px`（Apple HIG 标准），退出按钮建议 `min-height: 40px` 并留足外边距。
- **输入法与自动缩放**：移动端 `<input>` / `<textarea>` 字号 `>= 16px`，避免 iOS WKWebView 聚焦自动放大。
- **通知条位置**：全屏操控时把 Toast 提示移到顶部居中（`top: calc(58px + var(--safe-top))`；若有二级视角条则再下移到 `104px`），避免遮挡底部双手拇指操作区。
- **动态摇杆行程**：根据摇杆 DOM 实际宽高计算最大拖拽半径 `Math.max(20, (rect.width - knobSize) / 2)`，不要写死像素常数。
- **触感反馈分级**：进入/退出模式、跳跃、互动、点击地面使用 `haptic('light')`；进入编辑态使用 `haptic('medium')`；复制成功使用 `haptic('success')`。
- **容器层级**：沉浸式 HUD 元素优先使用 `position: absolute` 放在 `position: fixed; inset: 0` 的画布容器内部，避免祖先元素 `transform` / `filter` 造成 `position: fixed` 偏移。

## 5. 常见踩坑与排查

1. **点击按钮后按 `Space` 误触退出**：点击「散步」等开关按钮进入全屏模式后，需立即执行 `(document.activeElement as HTMLElement | null)?.blur()`，防止紧接着按 `Space` 跳跃时再次触发按钮 click。
2. **局部 CSS 覆盖优先级**：如果父页面存在 `with-hub`、`has(.bedroom-angles)` 等位置覆盖规则，沉浸式全屏样式必须使用明确且足够高的选择器优先级（如 `html[data-yunle-app] .home-experience.atlas.is-walk-active .scene-life`），确保右上角工具栏永远不会滑到左上角遮挡「退出」按钮。
3. **SSR Hydration 一致性**：区分 App 与普通浏览器优先依赖 `html[data-yunle-app]` 属性和 CSS 媒体查询 `@media (max-width: 720px)`，避免在模板首屏渲染时直接读取 `window.innerWidth` 或 `window.ylf`。
4. **切后台/失焦按键粘滞**：监听 `window.blur` 与 `document.visibilityState === 'hidden'`，自动清空方向键集合并重置摇杆偏移。
5. **软件 WebGL 截图超时**：在无头 Chromium 验证 3D 场景时，连续动画帧可能使 `capturePage` 超时，建议配合 DOM bounding-box 重叠检测与真实模型骨骼单测做自动化回归。
6. **禁止在 `<style scoped>` 中写 `:global(html[data-yunle-app]) .child`**：在 Vue / Vite 构建产物中，该写法可能被编译器或压缩器剥离后代选择器并合并成裸 `html[data-yunle-app] { display: none; ... }`，导致宿主 App 内整页不可见（`0×0`）。所有依赖 `html[data-yunle-app]` 的样式必须写在**独立的非 scoped `<style>` 块**中，并带上明确的根容器选择器（如 `html[data-yunle-app] .home-scene3d .walk-exit-btn`），同时在构建后检查产物 CSS 不包含裸 `html[data-yunle-app]{`。

## 6. QA 验收清单

- [ ] `320×568`、`390×844` 竖屏及 `844×390` 横屏下无横向溢出（`scrollWidth <= innerWidth`）。
- [ ] `1280×712` 桌面常规视角下，全屋与各子视角控件两两无重叠。
- [ ] 模拟 iOS `immersive` 模式：顶栏右上角操作区避让胶囊宽度（`right >= viewportWidth - capsuleRect.x + 8`），摇杆与主动作避让底部 `safeAreaInsets.bottom` 与左右刘海。
- [ ] 模拟 iOS `titlebar` 模式：进入全屏漫游时触发一次 `hideTitleBar()`，退出漫游 / 切到编辑态 / 卸载页面时触发一次 `showTitleBar()`。
- [ ] 全屏漫游时左上角「退出」按钮清晰可点，与右上角 `.scene-life`、顶部 `.bedroom-angles`、顶部 `.home-notice` 均无重叠。
- [ ] 键盘 `Space` / `E` / `Esc` 与触屏摇杆 / 跳跃 / 互动按钮均正常，无控制台报错。

### 验证首页交互

运行 `pnpm generate` 后启动 `pnpm preview`，再执行 `pnpm check:native-ui --url http://localhost:3000/`。已安装系统 Chrome 时可通过 `--chrome` 指定可执行文件。脚本使用独立访客会话，覆盖浏览器、无语义布局的 iOS、支持语义布局的 iOS 和拒绝接管四种路径。浏览器测试检查桥接消息与 Web 回退，原生外观和触控命中需在 iOS 上验收。

### 浏览器端模拟 `window.ylf` 参考脚本

```js
window.__ylfCalls = []
window.ylf = {
  version: 9,
  inYunleApp: true,
  canIUse: async () => true,
  getEnv: async () => ({
    platform: 'ios',
    displayMode: 'immersive', // 或 'titlebar'
    trusted: true,
    capabilities: [
      'native.navigation',
      'native.bar.header',
      'native.bar.segments',
      'native.bar.tools',
      'native.panel',
      'native.panel.row.action',
      'native.panel.row.choice',
      'native.panel.row.slider',
      'native.overlay.actionSheet',
      'native.overlay.confirm',
    ],
    titleBarVisible: false, // titlebar 模式下初始为 true
    capsuleVisible: true,
    safeAreaInsets: { top: 59, bottom: 34, left: 0, right: 0 },
    capsuleRect: { x: 294, y: 63, width: 84, height: 34 },
  }),
  hideTitleBar: async () => { window.__ylfCalls.push('hideTitleBar') },
  showTitleBar: async () => { window.__ylfCalls.push('showTitleBar') },
  haptic: async (style) => { window.__ylfCalls.push(`haptic:${style}`) },
  setClipboard: async () => {},
}
```

## 7. 参考文件

- 宿主桥接与避让计算：[composables/yunle-host.ts](../composables/yunle-host.ts)
- 安全区 CSS 变量：[styles/css-vars.css](../styles/css-vars.css)
- 顶栏模式切换：[components/home/HomeTopbar.vue](../components/home/HomeTopbar.vue)
- 全屏漫游壳层与标题栏联动：[components/home/HomeExperience.vue](../components/home/HomeExperience.vue)
- 双手摇杆/动作 HUD 与触控保护：[components/home/HomeScene3D.vue](../components/home/HomeScene3D.vue)
- 宿主单测：[tests/yunle-host.test.ts](../tests/yunle-host.test.ts)
