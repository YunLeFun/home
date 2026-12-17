# YunHome Floorplan JSON v1 规范

`home.yunle.fun` 使用厘米级声明式平面图格式（`layout: 'plan'`）描述自定义 3D 家园，方便社区创作者分享户型，或直接将现实户型图交给 AI 生成并在浏览器中一键搭出同款 3D 新家。

- **JSON Schema**：[`public/schemas/floorplan.v1.schema.json`](../public/schemas/floorplan.v1.schema.json)（线上地址 `https://home.yunle.fun/schemas/floorplan.v1.schema.json`）
- **类型定义**：[`types/floorplan.ts`](../types/floorplan.ts)
- **校验与编译实现**：[`utils/floorplan.ts`](../utils/floorplan.ts)

---

## 1. 最小可用示例

```json
{
  "$schema": "https://home.yunle.fun/schemas/floorplan.v1.schema.json",
  "schemaVersion": 1,
  "id": "seaview-loft",
  "name": "海景大平层",
  "description": "全景客厅、极客书房与海景主卧",
  "width": 1120,
  "height": 700,
  "defaultRoomId": "loft-living",
  "rooms": [
    {
      "id": "loft-living",
      "name": "全景客厅",
      "shortName": "客厅",
      "x": 0,
      "y": 0,
      "width": 520,
      "height": 480,
      "accent": "warm",
      "tiled": false
    },
    {
      "id": "loft-bedroom",
      "name": "海景主卧",
      "shortName": "主卧",
      "x": 520,
      "y": 0,
      "width": 600,
      "height": 480,
      "accent": "sky"
    },
    {
      "id": "loft-balcony",
      "name": "观海阳台",
      "shortName": "阳台",
      "x": 0,
      "y": 480,
      "width": 1120,
      "height": 220,
      "accent": "warm",
      "tiled": true
    }
  ],
  "furniture": [
    { "id": "loft-sofa", "kind": "sofa", "roomId": "loft-living", "planX": 190, "planY": 310, "rotation": 0 },
    { "id": "loft-table", "kind": "coffee-table", "roomId": "loft-living", "planX": 190, "planY": 195 },
    { "id": "loft-bed", "kind": "bed", "roomId": "loft-bedroom", "planX": 820, "planY": 180, "rotation": 0 },
    { "id": "loft-stand", "kind": "nightstand", "roomId": "loft-bedroom", "planX": 945, "planY": 120 }
  ]
}
```

> 只需提供 `rooms`（及可选 `furniture`），省略 `walls` / `surfaces` / `robotRoutes` 时编译器会自动推导出墙体、门洞、可摆放表面与扫地机清扫路线。

---

## 2. 顶层字段与校验约束 (`CustomFloorplanDocument`)

| 字段 | 类型 | 必填 | 校验约束与说明 |
| --- | --- | --- | --- |
| `$schema` | `string` | 否 | 建议填写 `https://home.yunle.fun/schemas/floorplan.v1.schema.json`，供编辑器补全 |
| `schemaVersion` | `1` | 是 | 固定为 `1`（缺省时编译器默认按 `1` 处理） |
| `id` | `string` | 是 | 匹配 `^[a-z0-9][a-z0-9-]{1,47}$`；不可使用系统保留值 `cloud-apartment` / `studio` / `my-home` / `comfort-suite` |
| `name` | `string` | 是 | 非空，最多 30 字符 |
| `description` | `string` | 否 | 最多 80 字符；省略时自动生成 `自定义 3D 户型 · N 个房间` |
| `width` | `number` | 是 | 总宽（西→东），单位厘米 `cm`，范围 `160–3000` |
| `height` | `number` | 是 | 总深（北→南），单位厘米 `cm`，范围 `160–3000` |
| `defaultRoomId` | `string` | 否 | 初始聚焦房间 ID，须匹配 `rooms[].id`；省略时优先选名称/ID 含 `living`/`客` 的房间，否则取第一个房间 |
| `rooms` | `CustomFloorplanRoom[]` | 是 | `1–16` 个房间 |
| `walls` | `PlanWall[]` | 否 | 显式墙体折线；省略时自动推导 |
| `furniture` | `CustomFloorplanFurnitureInput[]` | 否 | 家具列表 |
| `surfaces` | `HomeSurface[]` | 否 | 显式设备摆放面；省略时自动推导 |
| `robotRoutes` | `HomeRobotRoute[]` | 否 | 显式扫地机清扫路径；省略时自动推导 |

---

## 3. 坐标系与房间定义 (`rooms[]`)

- **平面坐标系**：单位为厘米（`cm`），左上角（西北角）为 `(0, 0)`，向东 `x` 增大，向南（朝向默认镜头）`y` 增大。
- **3D 换算关系**：`100 cm = 1 m`，3D 场景中心位于 `(width / 2, height / 2)`，整墙高 `260 cm`（`2.6 m`），切低墙高 `90 cm`（`0.9 m`），墙厚 `12 cm`（`0.12 m`）。

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | `string` | 是 | 房间唯一标识（自动 slug 化，不能重复） |
| `name` | `string` | 是 | 房间全称（最多 20 字符） |
| `shortName` | `string` | 否 | 顶部房间 Tab 短名（最多 8 字符，省略取 `name` 前 6 字） |
| `x`, `y` | `number` | 是 | 房间外接矩形左上角厘米坐标（须在户型总范围内） |
| `width`, `height` | `number` | 是 | 房间宽高（`cm`），最小 `60 × 60 cm` |
| `accent` | `'warm' \| 'sky' \| 'clay'` | 否 | 墙面色系：暖白 `#fbf7f0` / 晴空蓝 `#e8f1fb` / 暖陶 `#fcefe2`（省略时按顺序轮换） |
| `tiled` | `boolean` | 否 | `true` 铺瓷砖（适合厨房、卫生间、阳台）；默认 `false` 铺蜂蜜橡木地板 |
| `outline` | `HomePoint[]` | 否 | 可选非矩形地板轮廓（至少 3 个 `{ x, y }` 厘米顶点），用于 L 形客厅、飘窗或弧形阳台 |

---

## 4. 家具定义 (`furniture[]`) 与 23 种 `FurnitureKind`

### 字段说明

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | `string` | 是 | 家具唯一 ID（最多 64 字符） |
| `kind` | `FurnitureKind` | 是 | 见下表 23 种家具类型 |
| `roomId` | `string` | 是 | 所属房间 ID，须匹配 `rooms[].id` |
| `planX`, `planY` | `number` | 否 | **推荐**：家具中心相对全屋左上角的厘米坐标（未填 `x`/`z` 时生效；都省略则默认放房间几何中心） |
| `x`, `z` | `number` | 否 | 3D 场景米制坐标（以全屋中心为原点），优先级高于 `planX`/`planY` |
| `y` | `number` | 否 | 离地高度（米），常用于墙面件（`window` / `clock` / `shelf` / `moon-gate`）、吊灯（`pendant`）或桌面台灯（`table-lamp`） |
| `w`, `d`, `h` | `number` | 否 | 覆写默认宽 / 深 / 高（单位：**米**） |
| `rotation` | `0 \| 90 \| 180 \| 270` | 否 | 顺时针朝向角度：`0` 朝南/朝镜头、`90` 朝东、`180` 朝北、`270` 朝西（默认 `0`） |
| `variant` | `'arch' \| 'bush' \| 'tall'` | 否 | 造型变体：`window` 支持 `arch`（拱形窗）；`plant` 支持 `bush` / `tall` |
| `light` | `boolean` | 否 | 夜间/傍晚自动发光（适用于灯具类） |
| `tabletop` | `string` | 否 | 自定义桌面 surface ID；省略时自带桌面的家具自动生成 `<id>-top` |
| `on` | `string` | 否 | 依附的父家具 ID（如台灯放在矮柜上、吊灯悬于餐桌上方，拖拽父家具时随动） |

### 支持的全部 23 种 `FurnitureKind`

| `kind` | 中文名 | 安装方式 | 默认尺寸 `w × d (× h)`（m） | 可自由移动 | 自动生成桌面 | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| `sofa` | 沙发 | 地面 | `2.0 × 0.9` | 是 | 否 | 宽度 > 3.4 m 自动切换三座 |
| `coffee-table` | 茶几 | 地面 | `1.1 × 0.6 × 0.42` | 是 | **是** | 可放暖手宝 / 小夜灯 |
| `console` | 矮柜 | 地面 | `1.6 × 0.45 × 0.50` | 是 | **是** | 电视柜 / 边柜 |
| `dining-table` | 餐桌 | 地面 | `1.0 × 0.9 × 0.75` | 是 | **是** | 自带两侧餐椅与果盘 |
| `desk` | 书桌 | 地面 | `1.4 × 0.7 × 0.76` | 是 | **是** | 自带书桌椅与抽屉柜 |
| `bed` | 床 | 地面 | `1.5 × 2.0` | 是 | 否 | 含床头板、枕头与被褥 |
| `nightstand` | 床头柜 | 地面 | `0.5 × 0.45 × 0.56` | 是 | **是** | 可放小夜灯 / 暖手宝 |
| `laundry` | 洗衣柜 | 地面 | `1.5 × 0.6 × 0.90` | 是 | **是** | 滚筒洗衣机 + 烘干机操作台 |
| `counter` | 橱柜 | 地面 | `1.4 × 0.62 × 0.90` | 否 | 否 | 含水槽、灶台与油烟机；需桌面可显式指定 `tabletop` |
| `fridge` | 冰箱 | 地面 | `0.6 × 0.64 × 1.80` | 否 | 否 | 双门冰箱 |
| `vanity` | 洗手台 | 地面 | `0.7 × 0.48 × 0.82` | 否 | 否 | 卫生间面盆柜 |
| `toilet` | 马桶 | 地面 | `0.44 × 0.62` | 否 | 否 | 卫生间坐便器 |
| `bay-seat` | 飘窗 | 地面 | `1.8 × 0.5 × 0.45` | 否 | 否 | 飘窗台 + 软垫抱枕 |
| `rug` | 地毯 | 地面（扁平） | `2.0 × 1.4` | 是 | 否 | 不阻挡扫地机与设备 |
| `plant` | 绿植 | 地面 | `0.36 × 0.36` | 是 | 否 | 支持 `variant: "bush" \| "tall"` |
| `basket` | 收纳篮 | 地面 | `0.52 × 0.52` | 是 | 否 | 含折叠毛巾 |
| `floor-lamp` | 落地灯 | 地面 | `0.4 × 0.4` | 是 | 否 | 默认 `light: true` |
| `table-lamp` | 台灯 | 依附上方 | `0.32 × 0.32` | 否 | 否 | 建议配 `y` 与 `on` |
| `pendant` | 吊灯 | 悬挂上方 | `0.4 × 0.4` | 否 | 否 | `y` 为灯头离地高度，吊线自动连至天花板 |
| `window` | 窗 | 墙面 | `2.0 × 0.2` | 否 | 否 | 支持 `variant: "arch"`，带动态光束与窗帘 |
| `shelf` | 置物架 | 墙面 | `2.4 × 0.3` | 否 | 否 | 双层书架 + 多肉摆件 |
| `clock` | 挂钟 | 墙面 | `0.6 × 0.1` | 否 | 否 | 跟随本地实时时间走针 |
| `moon-gate` | 圆窗/圆镜 | 墙面 | `1.2 × 0.1` | 否 | 否 | 木框圆镜 / 园林月洞门 |

---

## 5. 自动推导规则

1. **墙体 (`walls`)**：省略时，系统提取所有房间边缘网格线：
   - 房间拼接处若长度 `≥ 150 cm`，自动居中开 `84 cm` 宽门洞；
   - 北侧外墙与东西向竖墙保持全高（`full`），南向和东西向横隔墙自动切低（`cut`）方便俯视观察；
   - 房间 `id` 或 `name` 含 `balcony` / `terrace` / `阳台` / `露台` 时，外沿自动切换为玻璃栏杆（`rail`）。
2. **可摆放表面 (`surfaces`)**：省略时，自动为每个非阳台房间生成 1 面朝向室内的墙面（接受 `air-conditioner`、`television`）、每个房间 1 块内缩地面（接受 `fan`、`robot-vacuum`），以及所有带桌面家具的 `tabletop`（接受 `hand-warmer`、`night-light`）。
3. **扫地机路径 (`robotRoutes`)**：省略时，按各房间内缩边界生成 6 点“弓”字形往复清扫路径。
4. **默认设备安置**：导入后自动为 6 台默认设备挑选不冲突的客厅/卧室墙面、地面与桌面位置。

---

## 6. 进阶自定义字段示例（可选）

当需要精确控制异形墙体、门洞位置、指定挂墙面或清扫路径时，可以显式传入 `walls`、`surfaces` 与 `robotRoutes`：

```json
{
  "walls": [
    {
      "points": [{ "x": 0, "y": 0 }, { "x": 800, "y": 0 }],
      "height": "full",
      "openings": [{ "at": 360, "width": 84 }]
    },
    {
      "points": [{ "x": 0, "y": 500 }, { "x": 800, "y": 500 }],
      "height": "cut"
    },
    {
      "points": [{ "x": 0, "y": 500 }, { "x": 0, "y": 680 }, { "x": 800, "y": 680 }, { "x": 800, "y": 500 }],
      "height": "rail"
    }
  ],
  "surfaces": [
    {
      "id": "living-north-wall",
      "roomId": "living",
      "name": "客厅北墙",
      "kind": "wall",
      "run": [{ "x": 0, "y": 0 }, { "x": 460, "y": 0 }],
      "polygon": [
        { "x": 20, "y": 28 },
        { "x": 440, "y": 28 },
        { "x": 440, "y": 158 },
        { "x": 20, "y": 158 }
      ],
      "accepts": ["air-conditioner", "television"]
    }
  ],
  "robotRoutes": [
    {
      "roomId": "living",
      "points": [
        { "x": 50, "y": 60 },
        { "x": 410, "y": 60 },
        { "x": 410, "y": 240 },
        { "x": 50, "y": 240 }
      ]
    }
  ]
}
```

> 说明：`wall` 类型 surface 的 `polygon` 使用**墙面局部坐标（cm）**：`x` 为沿 `run[0] → run[1]` 方向的距离，`y` 为从天花板顶部（`0`）向下到地面（`260`）的距离；法线自动指向所属 `roomId` 的中心。

---

## 7. 入口与持久化

- 在首页顶部栏点击 **「制作小家」** 按钮可打开四合一工作台：
  1. **AI 制作 / JSON**：填写需求描述或上传参考户型图，一键复制包含需求与规范的专属提示词发给任意 AI，或配置本机保存的 OpenAI 兼容接口 / Ollama 在页内直接生成并按报错自动修复，右侧提供实时平面预览、JSON 导出与导入。
  2. **画户型 / 临摹**：支持导入户型底图（调节透明度与底图总宽）对照手绘房间、门洞、窗户与家具，并可直接对正交矩形 JSON 户型做可视化微调。
  3. **上传 3D 模型**：支持上传或拖入 `.glb` / 单文件 `.gltf` 3D 模型，保存在浏览器 `IndexedDB`（上限 50 MB / 个，最多 12 套），提供旋转、缩放、展示底座、动画播放与昼夜光照切换。
  4. **我的小家**：统一管理本机保存的自定义户型与 3D 模型，支持查看、微调、下载备份与删除。
- 编辑已有自定义户型并保持同 `id` 点击 **「更新并查看 3D」** 时，会直接覆写并立即重建 3D 场景。
- 所有用户自定义户型（`localStorage` 中的 `yun-home:custom-plans:v1`，最多 12 套）、可选 AI 接口配置（`yun-home:ai-settings:v1`）与 3D 模型（`IndexedDB` 中的 `yun-home-local-models-v1`）**仅保存在当前浏览器本机，暂不做云同步**。
- 删除自定义户型时会自动清理引用该户型的本机已保存布局；当浏览器不支持 WebGL 或 3D 首屏加载中，自定义户型会显示对应的矢量平面蓝图预览。
