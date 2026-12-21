# AGENTS.md — Christmas Wonderland

> 本文件是 **Christmas Wonderland** 项目的长期协作说明，供 Antigravity、Gemini、Codex 等 AI Agent 共同遵循。
>
> 核心原则：**视觉品质优先、交互体验优先、工程稳定性作为底线。**
>
> Agent 在执行任务前必须先阅读本文件，并结合当前代码、资源和项目实际状态判断，不得仅凭历史描述假设功能仍然存在。
>
> **文档维护约定**：
> - **Part I（§1–§8）** 为长期生效的项目宪法与工程规范；
> - **Part II（§9–§11）** 为当前阶段状态快照（每次完成一个重要 Phase 后需同步刷新，避免过时状态误导后续会话）。

---

# Part I · 长期协作规范（Stable Rules）

## 1. Project Overview & Three-Space World

### 1.1 项目目标

这是一个以 **Christmas Wonderland** 为主题的沉浸式互动圣诞网页。它不是简单的 Three.js 特效演示，而是一个具有电影感、故事感和探索性的数字圣诞世界。

目标平台：

- PC / Desktop
- iOS / Android 移动浏览器
- 不同屏幕比例与硬件性能档位

核心体验：

1. 精美的圣诞室内与室外场景。
2. 具有空间纵深与层次感的 3DGS / 2.5D 混合视觉表现。
3. 粒子圣诞树、星光、极光、飘雪等克制自然的动态环境。
4. 礼盒、照片、心愿、隐藏内容等可探索交互元素。
5. 室内与室外场景自然衔接，并保持桌面端与移动端各自完整的视觉构图。

### 1.2 三空间世界观与渲染隔离红线

项目长期由三个相互关联的空间组成：

1. **Indoor（室内）**：已稳定的 `Vintage Noel` 复古圣诞小屋（含壁炉、礼盒、拍立得相册、心愿单、手势交互）。
2. **Outdoor（室外）**：`Midnight Glow` 室外圣诞世界（承载星尘圣诞树、Bloom 星河绽放、照片交互及室外探索）。
3. **Secret Attic（秘密阁楼）**：未来通过室内壁炉机关解锁的隐藏阁楼空间。室外木屋建筑设计必须预留可信的**上层阁楼窗 / 坡顶空间**与**石砌烟囱**，保证三空间在建筑逻辑上自洽。

**单引擎渲染隔离红线**：

- **严禁**同时运行室内与室外两套 3D / Gaussian 渲染引擎。
- 切换场景时必须干净卸载前一套 `Canvas`、`SparkRenderer`、资源纹理与摄像头句柄，避免移动端 WebGL Context 丢失、内存泄漏或机身过热。

---

## 2. Visual Identity

### 2.1 核心审美方向

项目的统一美术方向是：**Cinematic Christmas Realism（电影级圣诞浪漫写实）**。

主要特征：

- 真实自然的物理材质（雪面、风化原木、砌石、金属灯笼、织物毛毯）。
- 温暖克制的琥珀金灯光与午夜蓝冬夜的冷暖对比。
- 丰富但不杂乱的环境叙事细节。
- 电影级光影、空气透视与清晰的空间纵深。
- 适度的童话感与理想化氛围：自然、温馨、复古、浪漫。

核心审美准则：**真实的是材质和空间，理想化的是光影、构图和氛围。**

### 2.2 室内场景参考（Vintage Noel）

已有 `Vintage Noel` 室内圣诞小屋作为风格锚点（参考母图位于 `public/scenes/vintage25d/cabin_desktop_base.webp`），视觉特征包括：

- 温润复古胡桃木结构与横梁。
- 天然砌石壁炉与暖琥珀壁炉/台灯光影。
- 书架、木桌、深色多格木框窗。
- 圣诞袜、泰迪熊、酒红丝绒、格纹毛毯、深绿松枝、牛皮纸礼盒。
- 温馨自然、生活化且克制的复古节日装饰密度。

室外场景允许在空间、构图和建筑形式上独立发挥，但必须与室内在色彩关系、材质质感、冷暖光影、复古温馨氛围与装饰密度上保持统一，不能出现明显的美术割裂。

### 2.3 明确禁止的视觉方向

避免：

- 过度写实、冷清的北欧民宿或旅游宣传照片。
- 空旷寡淡、缺乏圣诞氛围的场景。
- 大面积单调无层次的天空或雪地。
- 过度奢华、廉价贺卡或节日海报感。
- 油画感与厚重笔触、廉价卡通风格。
- 过多装饰元素堆砌或满屏特效。
- 不必要的过强 Bloom 与过曝光晕。
- 静态背景与动态特效重复叠加产生重影。

**不要为了追求写实而牺牲圣诞氛围，也不要用堆砌特效弥补构图与光影不足。**

---

## 3. Scene Composition, Dual-Viewport & UI Safe Zones

### 3.1 三层空间构图

室外场景必须具有清晰的纵深层次，不能只是平面风景照：

- **Foreground（前景）**：低矮雪堆、复古木牌/灯笼/雪橇/石阶/松枝轻框景，提供近景遮挡与视差纵深。
- **Midground（中景）**：核心互动主舞台（开阔自然的雪地圣诞树落位区）、温馨复古小屋与室内入口动线、次级探索道具。
- **Background（远景）**：雪松林线、远山/湖面/峡谷轮廓与深邃星空。

具体元素落位根据定版方案决定，禁止机械复制旧室外版本的坐标布局。

### 3.2 双端独立构图与 UI 安全区

**Desktop（优先 `16:9`）**：

- 保持完整空间纵深与景别层次。
- **UI 安全区**：
  - 左上：标题、圣诞倒计时与副文案（需保留较暗、干净的夜空/背景）。
  - 右上：`Appearance / Sound / Settings` 导航菜单。
  - 底部居中：`相册 / Bloom / 手势` 功能操作栏（底部需有自然压暗的前景雪面或石阶承托，避免礼盒底部与底栏冲突）。
  - 中央：圣诞树、Bloom 星河与拍立得照片互动主舞台。

**Mobile（独立 `9:16` 纵向构图）**：

- **禁止**简单裁切桌面端母图作为移动端最终母图，必须独立生成或重排构图。
- **UI 安全区**：
  - 顶部约 `22%–32%`：干净、低干扰夜空承托标题、状态与右上菜单。
  - 中下部：宽敞、有纵向延展空间的互动主舞台（保证圣诞树、Bloom 星河、4 张以上照片与树下礼盒在竖屏比例协调、无重叠与视口裁切）。
  - 底部：安静暗部前景雪坡/石阶承托底部功能栏。

---

## 4. Static Assets, Dynamic Effects & 3DGS / 2.5D Discipline

必须从立项构思阶段起就明确区分**静态层、动态层与独立交互资产**，禁止将动态特效写死在最终运行底图上再重复叠加。

### 4.1 Static Layer（静态底图层）

原则上由静态母图 / 3DGS 场景承担：

- 天空基础底色与远景星幕基底。
- 远山、森林轮廓、固定地形与基础雪地。
- 木屋主体结构、烟囱、窗框、石阶、木栅栏、桥/码头等固定建筑。
- 固定不动的环境道具与基础环境光影。

### 4.2 Dynamic Layer（独立动态层）

优先由代码（GPU Shader / Three.js 粒子 / Canvas）或独立透明动态素材实现：

- 飘雪（多景深层次）。
- 极光、动态星光闪烁、偶发流星。
- 烟囱炊烟、灯笼火焰、窗内烛火/壁炉光微动。
- 实时粒子圣诞树、星尘光带、Bloom 绽放星河与受控环境光反射。
- 轻薄雾气、蒸汽等需要持续运动的环境效果。

根据最终视觉效果选择最合适的实现手段，不为了炫技而强行增加复杂度。

### 4.3 Interactive Assets（独立交互资产与技术路线定论）

- **室外场景当前正式路线（完整静态母图 + 轻量 2D 动态效果）**：
  - 室外主场景默认采用 `OutdoorStaticScene`（`outdoorEngine='static'`）：独立桌面 `16:9` 与移动端 `9:16` 完整定稿插画母图（已包含暖金灯光圣诞树与暖窗木屋）+ 单一轻量 2D Canvas 动态层（天空遮罩极光、3 景深飘雪、精准锚定烟囱炊烟、克制的树顶星与局部实灯微呼吸）。
  - **已停止室外粒子树（及 3DGS/Hybrid 树）作为默认渲染**：室外不再重复绘制 3D 圣诞树、不再做粒子树消融/重组/旋转，默认首屏零 WebGL/SPZ 开销；历史 3DGS / 2.5D / 粒子树引擎仅保留为显式 URL 参数回退（`?outdoorEngine=v3-gaussian|v3-2.5d|v2-gaussian|v1`）。
  - `Bloom 星光绽放` 与拍立得相册、手势识别（`HandTracker`）在静态室外场景中通过轻量星雪微光 + 拍立得回忆浮层 + 居中预览灯箱无缝保留，不破坏整体静谧雪夜构图。
- **室内场景 `Vintage Noel`（保持既有验证架构）**：继续保留 Apple SHARP 3DGS / 2.5D 分层交互与壁炉/礼盒/相册/心愿单能力，不受室外路线调整影响。

### 4.4 四阶段资产制作流程

1. **阶段一 · 完整效果概念图**：包含预期的圣诞树、极光、炊烟、灯光与装饰，供直观评判最终视觉方向。
2. **阶段二 · 干净静态母图**：定版后通过参考图编辑移除所有实时动态元素，保留自然基础光照与材质，确保无动态轮廓残留或明显修补空洞。
3. **阶段三 · 独立动态与交互资产**：按用途制作透明分层素材（保留边缘细节，禁止粗暴白阈值抠图）、2.5D 前景/天空深度遮罩、Apple SHARP `.spz` 或原生点云局部交互配置。
4. **阶段四 · 双端工程集成**：接入场景架构并完成空间重校准、接触阴影与光照/景深融合验收。

### 4.5 Apple SHARP（3DGS）与 2.5D 混合管线红线

- **SHARP 重建母图约束**：用于 Apple SHARP 单图重建的母图必须彻底清除半透明漂浮物（极光、炊烟、飘雪、薄雾）并避免前景大面积细碎孤立树枝遮挡主体，否则易产生飞点、拉丝或深度截断。
- **母图改版必做点云定量重校准**：即使相机内参完全不变，局部修改母图（如 V5.1 删除石板路与侧窗）仍会导致 Apple SHARP 单目深度估计产生 **5%–8% 的整体尺度漂移**。**严禁**只替换 `.spz` 文件而沿用旧锚点、`clearingPlane`、`sky_occ`/`fg_occ` 深度遮罩或 Spark `dyno` 局部点云包围盒，必须走 `tools/outdoor_v5_1/` 完整定量对比与双端重校准流程。
- **原生烘焙光源与点云形变防重影/防串扰**：
  - 母图已烘焙的光源（如前景煤油灯）做开关交互时，必须通过 Spark `dyno` `worldModifier` 同步压暗原生点云灯芯与雪面暖反光，不能只关闭叠加特效留下静态亮芯；
  - 相邻前景点云形变区（如圣诞木牌与右煤油灯）必须按实测 3DGS 点云聚类硬隔离 Z 深度边界，避免形变牵连邻近物件；
  - 动态窗光贴图必须严格匹配母图实存窗户数量（V5.1 仅正面 2 扇 + 阁楼 1 扇，实木右墙无侧窗，严禁残留幽灵窗光）。
- **安全深度锥**：3DGS 镜头平移、旋转、推近及长椅静谧观赏镜头必须严格限制在 SHARP 无撕裂深度锥内。
- **中央雪地几何连续性**：树体与道具落位区应精确贴合实测 `clearingPlane`，保证树干积雪包边、雪人/雪橇动态接触阴影与贴雪星尘自然贴地、无悬浮或被高斯深度截断。
- **双端色彩与 HDR Bloom 一致性**：桌面端仅对高亮度粒子/星芒施加选择性 HDR Bloom（阈值 `0.98`，不冲白实拍高斯背景）；移动端关闭 `EffectComposer` 后处理以控温，并通过 Shader `uDirectSrgb` 路径保持双端色调一致。

---

## 5. Nano Banana & Flow MCP Workflow

项目已接入本地 Nano Banana MCP（服务名：`flow` / `flow-mcp`），默认图片模型为 **Nano Banana 3**（原生 2K，**0 积分**）。

### 5.1 适用边界

- **优先用 Nano Banana（`flow-mcp`）**：场景概念图、美术方向探索、干净静态母图、局部参考图编辑、独立美术素材与双端构图对比。
- **坚持用代码实现**：实时粒子系统、自定义 Shader、手势识别、镜头运动控制与空间交互逻辑。

### 5.2 五阶段生图工作流

1. **Phase 1 · 概念探索**：一次性探索多套明显不同的桌面端完整效果概念图，等待用户评审选择，此阶段不同步消耗移动端出图。
2. **Phase 2 · 方案定版**：明确建筑、圣诞树、雪地、动静分层与交互区后再推进。
3. **Phase 3 · 资产生产**：生成高清桌面端干净静态母图与必要独立素材，检查边缘、遮挡和光照一致性。
4. **Phase 4 · 移动端适配**：基于定版桌面母图独立生成 `9:16` 竖屏构图（严禁简单裁切），复核交互区与 UI 安全区。
5. **Phase 5 · 工程集成**：接入现有场景架构，保持稳定交互并跑完双端回归验收。

### 5.3 状态、额度安全与实战避坑守则

1. **先查状态再调用**：每次触发 `flow-mcp` 生成前必须先调用 `flow_status` 检查登录态、项目状态与剩余积分。
2. **禁止未经确认消耗付费积分**：所有图片任务统一传 `max_credits: 0`；任何消耗付费积分的操作（视频生成、付费编辑等）必须先告知预估积分并获用户明确确认。
3. **Prompt 正向描述铁律**：Nano Banana / Flow **禁止在 Prompt 中提及不想要的元素**（如写 `no aurora / no smoke / no Christmas tree` 反而会诱导模型绘制它们）；制作干净静态母图时必须改为正向描述（如 `clear calm night sky`、`untouched empty snow clearing`）。
4. **批处理稳定性**：单个 Flow 项目卡片过多时易触发 `Flow's tile menu did not open`，每轮大探索建议用 `flow_new_project` 新建干净项目并配置 `retries: 1~2`；双端同源图用 `reference_previous: true` 或 `asset:<title>` 锁定材质与光影，同时显式描述独立竖屏构图。
5. **素材落盘保护**：`flow-mcp` 产物默认保存在 `D:\Users\zhangzhe\flow-mcp-data\out\`；未经用户确认，禁止覆盖 `chris/public/scenes/` 中的已有稳定资产，正式接入需压缩为 WebP / SPZ 并保留原始母图备份。

### 5.4 MCP 与上下文 Token 优化

1. 优先批量提交生成任务，而非逐张反复调用。
2. 使用合理间隔等待/轮询，避免高频无意义轮询。
3. 初步筛选优先小批次审图，避免在对话中反复读取同一张高清大图。
4. 未经用户确认，不自主开展多轮发散生图，概念阶段不生产无关资产。
5. 纯美术探索任务不扫描无关业务代码，不输出冗长工程分析。
6. 仅沉淀关键产物路径、Prompt 要点与评审结论；大型美术探索与工程实现可按需拆分会话。

---

## 6. Model Thinking, Agent Rules & Environment

### 6.1 思考深度建议

| 任务类型 | 推荐思考程度 |
| :--- | :--- |
| 普通素材生成与常规查询 | Low / Medium |
| 多套美术方案对比分析 | Medium |
| 场景空间规划与动静分层设计 | Medium / High |
| Three.js 复杂交互与相机控制 | High |
| Shader、GPU 粒子与跨端性能优化 | High |
| 跨端兼容（PC / iOS / Android）与复杂 Bug 排查 | High |

> 思考程度高不代表生图必然更好，Nano Banana 成图质量核心取决于清晰的构图描述、正向 Prompt、参考图策略与风格一致性。

### 6.2 Agent 执行守则

每次执行任务应遵循：

1. 先明确用户当前目标与约束，不擅自扩大范围。
2. 修改代码前先核查当前仓库真实代码与资产状态。
3. 涉及较大影响的架构或美术调整时，先给出方案再动手；常规迭代优先小范围精准修改。
4. 代码改动后必须运行构建与浏览器真实视觉/交互验证，如实汇报结果与遗留问题。

**明确禁止**：

- 未经确认进行大规模重构或删除已有稳定资产。
- 擅自修改已经稳定的 `Vintage Noel` 室内场景。
- 为了新视觉效果破坏已验证的手势、相册、聚焦或切换交互。
- 未经确认覆盖原始母图或回退基准。
- **未经用户在当前对话中明确指示，擅自执行 `git add`、`git commit`、`git push` 或修改提交历史**（改动保留在工作区供用户验收；确认提交时 commit message 遵循 Conventional Commits **英文类型前缀 + 中文描述**，如 `feat(outdoor-v2): ...`）。
- 将未实际验证的结果描述为“已通过测试”。

### 6.3 本机开发环境提示

- 操作系统为 **Windows**，默认终端为 **Windows PowerShell 5.1**（非 bash、非 pwsh 7+）：命令串联使用 `;` 并检查 `$LASTEXITCODE` / `$?`，避免 `&&`、`||` 或 POSIX 专用命令参数（如 `rm -rf`、`head -n`）。

---

## 7. Engineering Baseline, Key File Map & Regression

### 7.1 工程路径、技术栈与命令

- **实际工程与 Git 根目录**：`chris/`（注意不是外层 `chrismastree/`）。
- **核心技术栈**：React 19 + TypeScript 5.8 + Vite 6 + Tailwind CSS v4 + Three.js `0.174` + `@react-three/fiber` v9 + `@react-three/drei` + `@react-three/postprocessing` + `@sparkjsdev/spark` + `@mediapipe/hands`。
- **标准命令**（在 `chris/` 下执行）：
  - 开发预览：`npm run dev`
  - 完整构建：`npm run build`（自动先执行 `prebuild: copy-mediapipe.mjs`，再运行 `tsc --noEmit && vite build`）
  - 生产预览：`npm run preview`
- **引擎切换与 QA 调试参数**：
  - 室外默认引擎：`?outdoorEngine=static`（**当前默认**，完整静态母图 + 轻量 2D Canvas 动态效果）与 `?lite=1` / `?lite`（同引擎内置轻量档：降低雪花/炊烟密度并限帧 ~30fps）。
  - 室外历史回退对照（按需显式切换，默认不加载）：`?outdoorEngine=v3-gaussian` / `v3-2.5d` / `v5.0-gaussian` / `v5.0-2.5d` / `v2-gaussian` / `v2-2.5d` / `v1`。
  - 室内引擎：`?cabinEngine=gaussian`（默认）、`?cabinEngine=2.5d`（`?lite=1` 自动降级）。
  - 静态室外调试遥测：`window.__outdoorStaticDebug.getStats()`（返回 `variant`、`imageLoaded`、`skyMaskReady`、`stageRect`、`isLite`、`prefersReducedMotion`、`effects.fps/snowCount/smokeCount`）。

### 7.2 关键代码与资产入口地图（避免全仓盲扫）

- **应用入口与 UI**：
  - `src/App.tsx`（主题切换、双引擎隔离卸载、默认 `static` 室外路由、相册/心愿单/音频/聚焦/手势状态与 `outdoorAtmosphere` 持久化）
  - `src/components/HudOverlay.tsx`（顶部标题倒计时、外观/音效/设置抽屉、雪夜氛围控制、相册抽屉、底部操作栏）
  - `src/config/appearances.ts`（`midnight-glow` 与 `vintage-noel` 主题配置）
- **当前默认室外场景（`src/components/scene/outdoorStatic/`）**：
  - `OutdoorStaticScene.tsx`（双端按需单图加载、锁定比例无裁切舞台布局、Bloom 拍立得回忆浮层、居中预览灯箱与手势 Pinch 桥接）
  - `OutdoorStaticEffectsCanvas.tsx`（单一轻量 2D Canvas：天空遮罩蓝绿极光、3 景深飘雪、精准锚定烟囱炊烟、树顶星与局部实灯微呼吸、Bloom 星光与单指星雪光尾、页面隐藏暂停、`?lite=1` 与 `prefers-reduced-motion` 支持）
  - `outdoorStaticConfig.ts`（桌面 `1024×576` / 移动 `576×1024` 锚点配置与多屏幕比例无裁切适配算法）
- **历史室外 3DGS / 粒子树模块（已停用默认渲染，仅作显式回退保留）**：
  - `src/components/scene/outdoorV2/*`、`src/components/scene/ChristmasScene.tsx`（全部 `React.lazy` 懒加载，默认首屏不执行）
- **室内场景 Vintage Noel（稳定基线，勿误改）**：
  - `src/components/cabin25d/VintageCabinGaussianScene.tsx`
  - `src/components/cabin25d/VintageCabin25DScene.tsx`
  - `src/components/cabin25d/interactions/CabinInteractionLayer.tsx`
  - `src/components/cabin25d/CabinGestureOverlay.tsx`
- **运行时资产与离线工具链**：
  - `public/scenes/outdoor_static/`（**当前默认**：`outdoor_desktop.webp` 135.6 KB、`outdoor_mobile.webp` 116.1 KB、`sky_mask_desktop.png` 21.0 KB、`sky_mask_mobile.png` 13.2 KB；源图归档于 `assets-source/outdoor_static/`）
  - `tools/outdoor_static/prepare_outdoor_static_assets.py`（双端 WebP 导出、天空遮罩生成与灯点/烟囱锚点提取）
  - `public/scenes/vintage25d/`（室内稳定资产）；`public/scenes/outdoor_v5_1/`、`outdoor_v4/`、`outdoor_v3/`、`outdoor_v2/`（历史室外回退资产）

### 7.3 复用原则与受保护交互能力

**新的室外视觉或交互迭代不等于推倒重做底层架构。** 应优先复用已验证的 Hybrid 混合圣诞树、40K GPU 粒子与五阶段 Bloom 时间轴、Phase 2 七项动态环境、V5.0 六项轻交互状态机、3D 拍立得相册、IndexedDB 照片持久化、心愿单、音频引擎及手势控制（Air Trackpad + 握拳 Clutch + Pinch Lock 点击防漂移）。如确实需要调整底层架构，必须先分析影响范围并经用户确认。

### 7.4 工程修改必检回归清单

每轮涉及代码的修改至少完成以下核验（不得仅以编译通过作为验收标准）：

- [ ] `npm run build`（`tsc --noEmit && vite build`）零报错通过。
- [ ] **真实浏览器渲染截图与录屏验收**：覆盖桌面端（`1440×810`）、移动端 `9:16` 与主流全面屏（`390×844`），同机位对照检查接地阴影、无重影、UI 安全区与无视口裁切。
- [ ] **模拟环境与真机口径严格区分**：Playwright / Windows 无头 Chrome 测得的加载耗时与 FPS 仅用于新旧版本同环境横向对比，**严禁**直接等同于 iOS Safari / Android Chrome 真机硬件表现，报告中必须显式注明测试环境。
- [ ] **核心视觉与粒子默认态核验**：默认 `v5_1` + `hybrid` 树体正常，40K 结构粒子与 1,750 贴雪微星尘完整保留，树干雪边/雪人/雪橇无漂浮，无侧窗右墙零残影发光。
- [ ] **六项轻交互与原有系统回归**：雪人/雪橇/双煤油灯独立开关/圣诞木牌/长椅静谧观赏/夜空流星（含冷却与拖拽防误触）动画结束归零无残留；Bloom/Gather 快速重复与中途反向、照片聚焦/`ESC`/`Return`、音效、手势入口、室内外切换卸载均正常。
- [ ] **多模式回退兼容核验**：`?outdoorMaster=v5_0`、`?outdoorEngine=v3-2.5d`、`?lite`、`?treeMode=particle`、`?treeMode=image` 及 `Vintage Noel` 室内场景均通过，全程 `Console Errors`、`Page Errors`、`Failed Requests` 均为 `0`。

---

## 8. Communication & Delivery

与用户沟通时：

- 默认使用中文清晰解释技术与美术方案，专业克制、不堆砌术语。
- 重要设计取舍说明原因与权衡，不为了显得工作量大而增加无谓复杂度。
- 不确定的技术路线先验证再定论；涉及视觉方案优先呈现实际示意图与对比，而非空泛文字。
- 需要移交其他 Agent 执行时，可提供直接可执行的清晰 Prompt。

每轮任务完成后简明汇报：

1. 本轮完成内容。
2. 修改的代码与资产路径（含可点击链接）。
3. 构建、实机截图/录屏与回归测试结果。
4. 当前存在的问题或风险。
5. 下一步建议（如待确认提交，附建议 commit message）。

---

# Part II · 当前阶段快照（Current Stage Snapshot）

> **Last Updated**：`2026-12-21`（**新版圣诞室外场景 · 完整静态场景 + 轻量动态效果**已完成集成、多分辨率实测与交互回归验证，正式替代旧室外粒子树 / 3DGS 作为默认实现。）

## 9. Current Outdoor Scene Status

室外场景已正式确立并上线 **完整静态场景 + 轻量动态效果（`OutdoorStaticScene`）** 路线：

### 9.1 当前默认室外实现核心能力

1. **双端独立定稿母图与无裁切适配（`public/scenes/outdoor_static/`）**
   - 桌面端 `16:9`（`outdoor_desktop.webp`，`135.6 KB`）与移动端 `9:16`（`outdoor_mobile.webp`，`116.1 KB`）按屏幕比例独立按需加载，不同时下载两张大图。
   - 桌面端以主体焦点 `(44%, 46%)` + 超宽屏树顶星净空保护适配 `1920×1080`、`1440×900`、`2560×1080`；移动端针对 `390×844`、`375×812`、`360×800` 采用 `104%` 等比锁定宽度 + 上下夜空/雪地无缝渐变羽化，保证圣诞树与木屋完整无裁切且零拉伸。
2. **停止室外粒子树默认渲染与冗余设置清理**
   - 默认室外场景仅展示母图中的真实圣诞树，不再运行 40K 粒子树、Hybrid 树或 Spark 3DGS；Settings 面板针对默认静态模式替换为精简的 `02 / Atmosphere · 雪夜氛围`（飘雪密度、极光、炊烟、灯火微光），历史 3D/3DGS 场景通过懒加载保留为显式 `?outdoorEngine=...` 回退。
3. **四项克制轻量动态效果（单一 2D Canvas，复用于 `CabinWindowCanvas` / `CabinLivingDetailsCanvas` / `CabinTreeLightsCanvas` 配方）**
   - **极光**：柔美蓝绿丝带极光，通过像素级羽化遮罩 `sky_mask_{desktop,mobile}.png` 严格限定在天空区域，绝不覆盖圣诞树、木屋与松林。
   - **飘雪**：全视口 3 景深自然飘雪（远景细小缓降、中景柔和摆动与近树微暖光、近景轻柔虚化雪花），无方块颗粒与重复轨迹。
   - **烟囱炊烟**：像素级锚定桌面 `(0.709, 0.476)` 与移动 `(0.830, 0.512)` 烟囱顶口，浅灰半透明轻烟自然升散。
   - **树顶星与局部实灯微呼吸**：不重绘灯串，仅对树顶星及 16–18 处真实亮灯点与木屋暖窗施加极轻微异步呼吸。
4. **全功能兼容与性能档位**
   - 完整保留顶部导航、Appearance、Sound、Settings、倒计时、相册与居中预览灯箱、Featured Action（`Bloom` 拍立得浮现与星雪微光 / `Gather`）、手势识别（`HandTracker`）、`Vintage Noel` 室内切换及零动画残留卸载。
   - 支持 `?lite=1`（雪花 `118 → 48`、烟雾 `14 → 8`、限帧 ~30fps）、`prefers-reduced-motion`（自动静帧停止 RAF）及页面隐藏自动暂停。

### 9.2 室内场景基线（受保护）

- `Vintage Noel` 室内小屋（3DGS + 2.5D、壁炉/热点/手势/相册/心愿单）保持完全不变与零回归稳定状态。

---

## 10. Upcoming Roadmap & Current Boundaries（后续路线图与暂缓边界）

1. **真实移动设备硬件 QA 复核**：在真实 iPhone Safari（含动态地址栏与安全区域）与 Android Chrome 上复核静态室外流畅度、手势摄像头与室内外切换体验。
2. **室外木屋入口 ↔ Vintage Noel 室内空间转场**：后续可在静态木屋位置添加轻柔入口热点，平滑衔接进入室内小屋。
3. **Secret Attic（秘密阁楼）与室内礼盒深化**：保留三空间世界观与室内扩展能力。

---

## 11. Frozen Assets & Current Priorities（资产保护与当前优先级）

- **已冻结资产**：`public/scenes/outdoor_static/`（及 `assets-source/outdoor_static/` 源图）、`Vintage Noel` 室内全部代码与资产、历史室外回退资产。
- **当前优先级**：真机实测复核 → 依据用户确认推进木屋室内外入口转场或室内深化交互。

---

# Final Principle

Christmas Wonderland 的目标不是单纯堆砌特效，而是创造一个让人愿意停留、探索并感受到温暖节日氛围的数字圣诞世界。

**视觉统一性 > 单个特效的复杂程度。**

**完整体验 > 单一页面的视觉炫技。**

**稳定的交互 > 不必要的技术复杂度。**

所有美术、架构与开发决策均应围绕这三条核心原则展开。
