# yunbot 01

九号 Fz3 110 是建模参考。画面和模型导出统一使用虚构名称 yunbot，前面板使用 Y 徽标。第 2 版清单使用 yunbot-01 前缀和 yunbot_01 根节点。角色头盔的字标由影片工程绘制。

Home 在这里维护车体、材质和配件。[建模源码](./model.ts)生成两款共用骨架的场景资产。[清单](./asset.json)锁定导出的 GLB。人物、服装、头盔和骑行动作由使用方装配。车牌保留空白，模型不含照片、真实车牌或位置数据。

| 配置 | 用途 | 随车配件 |
| --- | --- | --- |
| `base` | 单座基础款，供场景复用 | 车尾短扶手，无后座、短风挡和手机支架 |
| `custom` | 《另存为》通勤镜头，按车主照片还原 | 分体后座、靠背、长扶手、乘客脚踏、黑色短风挡、小熊支架 |

基础款按改装车去掉选装件推定，尚无改装前照片可核对。两款沿用片中小云的比例，尺寸不可用于实车装配。

## 导出

在 Home 根目录使用项目指定的 Node.js 和锁定依赖。目标目录将写入四份 GLB 和 asset.json，命令同时输出 JSON。使用独立输出目录，避免覆盖已采用的模型。

```sh
pnpm vehicle:export "$HOME/Movies/Home-Vehicles"
pnpm exec vitest run tests/vehicle.test.ts
```

`standard` 用于近景和渲染，`mobile` 降低曲面细分并省略胎纹、刹车盘小孔和坐垫侧纹。两档使用相同节点。选择清单记录后，按 `<assetId>.glb` 获取文件并校验 SHA-256。影片使用锁定的版本。模型更新时先导出到新目录，检查两款的前后视图和骑姿，再将新清单与源码一起纳入版本管理。Home 仓库不需要提交导出的二进制。

## 场景使用

```ts
import { createFz3 } from '~/models/vehicles/ninebot-fz3-110/model'

const { root, wheels, steering } = createFz3({
  variant: 'custom',
  detail: 'mobile',
  accessories: { phoneMount: false },
})
scene.add(root)
steering.rotation.y = 0.1
for (const wheel of wheels) wheel.rotation.x = distance / wheel.userData.radius
```

车头朝 +Z，车手左侧为 +X，路面在 Y = 0。行程和半径用模型本地单位。前后轮中心位于 Z = ±0.397。前轮随转向组件偏航。前座与左右握把在两种配置下位置相同。

| 节点 | 用法 |
| --- | --- |
| `FrontWheel`、`RearWheel` | 绕各自局部 X 轴转动，半径来自节点的 userData.radius |
| `Steering`、`GripL`、`GripR` | 车把、前轮、仪表和后视镜连动，握把用于定位手部 |
| `Saddle`、`PassengerSeat`、`Backrest` | 主座及后排组件。通过 passengerSeat 开关同步切换尾灯安装位置和扶手 |
| `Windscreen`、`PhoneMount` | 通过 windscreen、phoneMount 独立控制 |
| `Dashboard`、`TailLamp` | 仪表与尾灯，发光材质不依赖外部纹理 |
| `Kickstand` | 默认折起，局部 rotation.x 为 0 时展开 |

切换整车配置时重新生成模型或切换至对应 GLB。只隐藏后座节点会留下改装款的尾灯位置。销毁程序化模型时释放其几何体和材质。
