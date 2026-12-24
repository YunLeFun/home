# 云乐坊 App（iOS / Android）沉浸式适配规范

本文沉淀自 `YunLeFun/home`（3D 家园及小云沉浸式漫游）的实践，面向云乐坊生态内所有 Web、3D、交互类微应用，提供可复用的宿主容器适配策略、布局规范、交互准则与验收清单。

## 1. 宿主容器契约（`window.ylf`）

微应用在普通浏览器与 SSR 环境中必须可正常运行；仅当检测到 `window.ylf?.inYunleApp` 为真时启用原生桥接能力。

| 接口 / 字段 | 用途 | 降级策略 |
| --- | --- | --- |
| `getEnv()` | 读取 `platform`、`displayMode`（`immersive` / `titlebar`）、`titleBarVisible`、`capsuleVisible`、`safeAreaInsets`、`capsuleRect` | 读取失败时保留默认安全区（`env(safe-area-inset-*)`），仅标记 `inApp = true` |
| `canIUse(method)` | 在调用 `haptic`、`setClipboard` 等可选能力前探测可用性并缓存结果 | 不支持时静默 no-op 或回退 Web API |
| `hideTitleBar()` / `showTitleBar()` | 在 `displayMode === 'titlebar'` 下按需临时隐藏/恢复原生导航栏 | 必须幂等封装；仅在状态确实变化时调用，异常静默吞掉 |
| `haptic(style)` | 提供 `light` / `medium` / `heavy` / `success` 原生触感反馈 | 普通浏览器静默忽略 |
| `setClipboard(text)` | WKWebView 限制 Web Clipboard API 时的剪贴板兜底 | 先尝试 `navigator.clipboard.writeText`，失败再调用桥接 |

参考实现：[composables/yunle-host.ts](../composables/yunle-host.ts)。

### 根节点状态标记

初始化 `getEnv()` 以及监听 `resize` / `orientationchange` 后，统一把宿主状态写到 `document.documentElement`：

- `data-yunle-app="ios" | "android"`（仅宿主内存在）
- `data-yunle-display="immersive" | "titlebar"`
- `--app-safe-top` / `--app-safe-bottom` / `--app-safe-left` / `--app-safe-right`（像素整数）
- `--app-capsule-right`（右上角悬浮胶囊所需右避让宽度，仅当 `titleBarVisible === false && capsuleVisible === true` 且胶囊位于右上区域时生效）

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

5. 胶囊避让计算规则（参考 [`computeCapsuleClearance`](../composables/yunle-host.ts#L74-L89)）：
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

### 浏览器端模拟 `window.ylf` 参考脚本

```js
window.__ylfCalls = []
window.ylf = {
  version: 1,
  inYunleApp: true,
  canIUse: async () => true,
  getEnv: async () => ({
    platform: 'ios',
    displayMode: 'immersive', // 或 'titlebar'
    titleBarVisible: false,   // titlebar 模式下初始为 true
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
