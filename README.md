# CosmicMemoir — 宇宙回忆录

基于天体物理隐喻的交互式回忆录。Vite 多页站点：登录页（React + Three Fiber）+ 回忆录主页面（原生 Three.js Canvas 场景）。

- 线上地址：<https://sayzwx.github.io/cosmic-memoir/>
- 开发分支：`m8-v3-dev`
- 部署分支：`gh-pages`
- 本地开发：`npm run dev` → `http://127.0.0.1:5173/`

## 章节结构

| 章节 | 主题 | 场景类型 | 状态 |
|---|---|---|---|
| 0 童年 | 影子的重量 / 空气湿度的权重 | darkMatter（M8 暗物质宇宙网） | 已完成 |
| 1 离别 | 远去的背影 / 末班列车 | redshift（M9 红移宇宙网） | 已完成 |
| 2 转折 | 沉默的边界 / 那次不可逆的告别 | eventHorizon | 已完成 |
| 3 碎裂与重组 | 碎裂与重组 | rocheLimit | 已完成 |
| 4 执念 | 周期性发作的执念 | gravitationalWave | 已完成 |

章节数据位于 `data/memories.json`，章节切换通过宇宙魔方（aether cube）完成。

## 今日版本（2026-08-13）

本版本在 `m8-v3-dev` 分支发布，主要更新：

### 宇宙魔方展开重构（M8/M9 共用，模块版本 `m8-v7-06`）
- **晶体球升级**：5 分支末端的"塑料球"（表面着色球）替换为**内置漂浮体积云**——ray-march 球内 3D 密度场（5 种宇宙形态：超新星壳层 / 蓝色旋涡 / 三色碰撞 / 恒星育婴室 / 螺旋烟圈）+ 中心光照 + 缓慢流动漂浮；外层加**晶体外壳**（菲涅尔折射色散 + 能量流动细纹 + 高光），悬停点亮
- **中心能量源强化**：新增白热恒星核（湍流 + 强辉光 + 呼吸脉动，展开中心的视觉锚点）；光晕增至 4 层（新增近核强光层）；吸积盘粒子 140→220、亮度提升
- **章节名悬停浮现**：漂浮文字不再常驻，仅鼠标悬停对应晶体球时淡入显示（M8/M9 均接入 pointermove hover 检测）
- 保留上版能力：高能粒子流沿弧线加速流向中心被吸收、环绕轨道视角、黑屏修复

### 清理
- 移除未使用依赖 `@react-three/drei`、死模块 `engine/renderers/redshift/recessionGalaxies.js`、调试残留 `screenshot_raw.txt`（1.7MB）
- `.gitignore` 增加 `.vite/` 缓存目录

## 版本历史（2026-08-12）

本版本在 `m8-v3-dev` 分支发布，主要更新：

### M8 暗物质宇宙网
- **宇宙魔方（章节选择入口）重构**：由 6 面铰链式十字展开改回 5 分支能量放射展开（v6 版），菱形晶体做天体式 3D 体自旋（各轴周期 9-20s），展开动画期间面向相机、稳定后自由翻滚
- **降曝光**：等离子弧管、星云、晶体边线、中心光晕、星芒、喷流、蓄力增亮全链路下调约 35-50%，白粒子概率降低，避免画面刺眼
- **折线闪电 → 光晕 + 粒子流**：锯齿折线电弧全部移除，改为弧管 + 沿路径流动粒子 + 电弧根部柔和光晕
- **5 分支对应 5 章节**：标签改为 `童年 / 离别 / 转折 / 碎裂与重组 / 执念`，faceIndex → chapterIndex 一一对应
- **魔方位置**：从核心棱镜重叠处移到晶体网络之外的左前方空位，不再遮挡交互主体
- **M8 晶体优化**：
  - 行星锚点的"透明半圆罩"改为暗影行星（单面、深蓝渐变、透明度 0.28）
  - 最终奇点晶体的近纯黑不透明 shader 改为中心透亮 + fresnel 亮边，depthWrite 全部关闭，消除展开视角的"黑色方块 / 区域黑屏闪烁"
  - FINAL 节点可见性改为距离阈值加滞后 + 平滑淡入淡出
- **修复切章崩溃**：`CosmicAetherCube.dispose` 中遍历 children 时 `removeFromParent` 导致数组越界（`collectRenderables` 先收集再释放）

### M9 红移宇宙网
- **拖动方向**：上下拖动（pitch）反转，水平（yaw）不变（M9 与 M8 约定有意不同）
- **宇宙魔方接入 M9 场景**：位于 `[0, 120, 900]`（核心与相机之间），点击拉近 + 铰链展开选择章节，Escape 收拢
- **不跳转自己**：点击当前所在章节（chapter 1）时提示"当前就在此章节"且不派发切章事件

### 其他
- 版本缓存策略：魔方模块以 `?v=m8-v7-04` 动态 import，避免浏览器缓存旧版
- 清理：删除 `dist/` 旧构建、调试截图 `current_screenshot.png`、旧分支 `m8-v3`

## 认证

- 用户名：`mjsx`
- 密码：`foo`
- 会话超时：1 小时；`?logout` 清除会话
- 逻辑：`src/hooks/useAuth.js`

## 开发命令

```powershell
npm run dev        # 本地开发（Vite）
npm run build      # 构建到 dist/
npm test           # Vitest 测试
node --check <file> # 单文件语法检查（引擎代码）
```

## 部署

```powershell
npx gh-pages -d dist -b gh-pages -m "deploy: <message>"
```

## 验证状态

- Vitest：97/97 通过
- 引擎代码 `node --check`：全部通过
- 浏览器端到端验证：魔方展开 → 5 晶体球（体积云）→ 中心能量核心 → 悬停浮现章节名 → 点击切章 → 新渲染器挂载，全程无 sceneError / shader 错误

## 关键文件

| 文件 | 用途 |
|---|---|
| `engine/renderers/darkMatter/CosmicAetherCube.js` | 宇宙魔方（5 分支展开、3D 翻滚、章节选择） |
| `engine/renderers/DarkMatterRenderer.js` | M8 暗物质场景渲染器 |
| `engine/renderers/darkMatter/CrystalMemoryNode.js` | M8 晶体记忆节点 |
| `engine/renderers/RedshiftRenderer.js` | M9 红移场景渲染器 |
| `engine/renderers/redshift/FlightCamera.js` | M9 飞行相机（拖动反转在此） |
| `engine/core/SceneRouter.js` | 场景路由（章节挂载） |
| `js/app.js` | 主页面逻辑（章节跳转事件链） |
| `data/memories.json` | 全部章节数据 |

## 详细文档

- 交接说明：`HANDOVER.md`、`docs/HANDOVER_2026-07-29.md`
- 主页面模块：`docs/MAIN_PAGE_MODULES.md`
- M2 叙事 UI 规格：`docs/M2_NARRATIVE_UI_SPEC.md`
- M9 使用指南：`docs/M9_USAGE_GUIDE.md`
- 未来章节规划：`prompt/`（M10/M11/M12 设计文档）
