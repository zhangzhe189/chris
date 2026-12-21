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

以下对象应作为独立分层资产、空间热点或原生点云局部交互区管理，避免与背景静态绘制重复：

- **Hybrid 混合圣诞树主体与树顶星**：实体云杉分层微曲面（含树干底部积雪包边与接触阴影融合）+ 40,000 GPU 结构粒子/灯珠 + 金色螺旋光带 + 精致树顶星 + 树底雪地暖映光。**室外已定版去除树下礼盒堆**，后续不再为了遮挡树底重新添加礼盒。
- **室外前景/中景独立装饰道具（雪人、载礼雪橇）**：经实测，独立 Blender/3D GLB 模型在材质、光影与清晰度上容易与 Apple SHARP 3DGS 背景产生视觉割裂；因此**室外已放弃继续迭代独立 GLB 道具路线**，统一沿用与室内 `Vintage Noel` 一致的混合方案——**Apple SHARP 3DGS 底图 + AI 透明分层微曲面图像资产 + Spark `dyno` 原生点云局部形变/调暗 + GPU Shader/粒子**（历史 GLB 仅作 `?propMode=glb` 回退对照）。
- **漂浮拍立得照片与聚焦视图**。
- **木屋门廊/入口触发区（未来室内外转场预留）及 6 项户外轻交互热点**（雪人、雪橇、双前景煤油灯、圣诞木牌、左侧长椅、空旷夜空）。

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
  - 室外主引擎：`?outdoorEngine=v3-gaussian`（默认，3DGS）、`?outdoorEngine=v3-2.5d`（2.5D 分层回退）、`?lite`（轻量降级至 2.5D）。
  - 室外母图版本：`?outdoorMaster=v5_1`（默认，纯白雪地庭院 + 无侧窗实木右墙）、`?outdoorMaster=v5_0`（或 `?outdoorMaster=v3-legacy` / `?outdoorEngine=v5.0-gaussian` / `v5.0-2.5d`，回退旧版石板小径与右侧有窗木屋）。
  - 室外更早历史对照：`?outdoorEngine=v2-gaussian` / `v2-2.5d`（V2 基线）、`?outdoorEngine=v1`（旧版纯 3D 对照）。
  - 圣诞树与道具调试：`?treeMode=hybrid`（默认混合树） / `particle`（纯 40K 粒子树） / `image`（纯实体云杉树）；`?propMode=layered`（默认透明分层道具） / `glb`（历史 GLB 回退）；`?v3Phase=1|2|3`。
  - 室内引擎：`?cabinEngine=gaussian`（默认）、`?cabinEngine=2.5d`。
  - 视觉定帧与遥测：`?appearance=midnight-glow&freezeTime=4.0&bloomStage=0..5`，配合 `window.__outdoorV2Debug`（含 `setPreset`、`setBloomStage`、`getBloomState`、`setTreeMode`、`setPropMode`、`setV3Phase`、环境/道具开关、6 项轻交互触发与 `getStats`）。

### 7.2 关键代码与资产入口地图（避免全仓盲扫）

- **应用入口与 UI**：
  - `src/App.tsx`（主题切换、双引擎隔离卸载、相册/心愿单/音频/聚焦状态管理与引擎参数路由）
  - `src/components/HudOverlay.tsx`（顶部标题倒计时、外观/音效/设置抽屉、底部操作栏与静谧观赏模式 UI 淡出）
  - `src/config/appearances.ts`（`midnight-glow` 与 `vintage-noel` 主题配置）
- **室外场景核心模块（`src/components/scene/outdoorV2/`）**：
  - `OutdoorV2GaussianScene.tsx`（Spark 3DGS 主引擎、相机安全锥、V5.1/V5.0 资产加载与 `dyno` 交互挂载）
  - `OutdoorV225DScene.tsx`（2.5D 分层备选与 `?lite` 引擎，同步支持 V5.1/V5.0 与 2.5D 煤油灯暗化）
  - `outdoorV2Shared.tsx`（`OutdoorMasterRevision` 路由、`OUTDOOR_V5_1_CALIBRATION` / `OUTDOOR_V3_CALIBRATION` / `OUTDOOR_V2_CALIBRATION`、预留锚点、雪面暖光、飘雪与手势自转）
  - `OutdoorV4HybridSpruce.tsx`（V4.1 混合云杉树体微曲面、灯珠嵌枝暖映、树干底部积雪包边与接地阴影融合）
  - `OutdoorV2HybridTree.tsx`（40K GPU 结构粒子树、1,750 贴雪微星尘、金色螺旋光带、精致树顶星）
  - `outdoorV2BloomChoreography.ts`（五阶段连续可逆时间轴与三维倾斜星河坐标）
  - `OutdoorV3Environment.tsx` + `outdoorV51EnvData.ts` / `outdoorV3EnvData.ts`（Phase 2 七项动态环境：极光、炊烟、多景深飘雪、灯串、煤油灯/路灯微颤、实存木屋暖窗与偶发流星）
  - `OutdoorV3LayeredProps.tsx`（雪人、载礼雪橇透明分层微曲面道具、动态接触阴影与交互动画）
  - `outdoorV5Living.ts` + `OutdoorV5LivingEffects.tsx`（V5.0/V5.1 六项轻交互热点、Spark `dyno` 原生点云形变/熄灯控制器、木牌落雪与长椅静谧观赏）
  - `OutdoorV3InteractiveProps.tsx`（保留历史 GLB 道具回退入口）
  - `src/components/scene/PhotoGallery3D.tsx`（拍立得 3D 相册、阶段四错峰浮现与点击聚焦）
- **室内场景 Vintage Noel（稳定基线，勿误改）**：
  - `src/components/cabin25d/VintageCabinGaussianScene.tsx`
  - `src/components/cabin25d/VintageCabin25DScene.tsx`
  - `src/components/cabin25d/interactions/CabinInteractionLayer.tsx`
  - `src/components/cabin25d/CabinGestureOverlay.tsx`
- **运行时资产与离线重建工具链**：
  - `public/scenes/outdoor_v5_1/`（当前默认 V5.1 双端 SPZ、2.5D WebP、`sky_occ`/`fg_occ` 与 3 扇实存暖窗）
  - `public/scenes/outdoor_v4/`（Hybrid 混合云杉树与树干接地辅助资产）
  - `public/scenes/outdoor_v3/`（V5.0 回退底图/SPZ 与雪人、载礼雪橇透明 PNG 分层资产）
  - `public/scenes/outdoor_v2/`、`public/scenes/vintage25d/`（V2 与室内稳定资产）
  - `tools/outdoor_v5_1/`（SHARP 双端重建、PLY→SPZ 转码、2.5D/遮罩生成、新旧点云定量差分与交互边界提取脚本）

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

> **Last Updated**：`2026-12-21`（**Outdoor V5.1** 已完成验收并推送至 `origin/main` `89d13fa`；室外庭院的美术定稿、混合圣诞树、动态环境与六项轻交互均已落位，进入下一阶段前请同步核对本节。）

## 9. Current Outdoor Scene Status（截至 `89d13fa`）

室外场景已选定并定稿为 **Enchanted Woodland 魔法森林圣诞庭院**，已完成 V3 → V4.1 → V5.0 → V5.1 全链路演进并合入 `main`：

### 9.1 已定稿并上线的五大核心板块

1. **V5.1 最终定稿母图与双端 Apple SHARP 3DGS 重建（`89d13fa`）**
   - 母图最终美术定版：移除中央石板小径改为自然连续纯白雪地庭院；移除木屋右侧全部窗户；重塑右墙为上竖板三角形山墙 + 下横向原木，与室内 `Vintage Noel` 建筑结构自洽。
   - 双端独立重建与定量重校准：桌面端 `16:9`（`outdoor_v5_1_desktop_sharp.spz`，`14.55 MB` / `1,020,000 splats`）、移动端 `9:16`（`outdoor_v5_1_mobile_sharp.spz`，`12.35 MB` / `880,000 splats`），同步更新 `25d/` HD/Lite/FG WebP、`sky_occ`/`fg_occ` 深度遮罩及 3 扇实存木屋暖窗贴图。
   - 旧版 V5.0（石板路 + 右侧有窗木屋，`public/scenes/outdoor_v3/`）完整保留，可通过 `?outdoorMaster=v5_0` 或 `?outdoorEngine=v5.0-gaussian` 一键回退。
2. **V4.1 Hybrid 混合圣诞树默认上线（`a5bb955` / `4a718a8`）**
   - 采用实体云杉透明微曲面 + 40,000 GPU 结构粒子/嵌枝暖金灯珠 + 连续柔和金色螺旋灯带 + 精致树顶星 + 树底雪地暖映光。
   - 已完成树干底部自然积雪包边、接触阴影与羽化落地融合，并**正式去除室外树下礼盒堆**。
   - 完整保留五阶段可逆 Bloom / Gather 粒子架构及 `?treeMode=particle` / `?treeMode=image` 回退对照入口。
3. **V3 Phase 2 七项动态环境（`1212869`，已全量迁移校准至 V5.1）**
   - 柔和绿丝带极光（含森林/木屋/前景松枝遮挡及 Bloom 阶段亮度避让）、烟囱连续炊烟、多景深 GPU 飘雪（与炊烟同风向及靠近灯火暖光染色）、松枝/门廊非同步灯串微动、煤油灯与路灯火焰微颤、仅 3 扇实存木屋暖窗微动（`attic-dormer` 阁楼窗独立控制预留）、低频偶发流星。
4. **V3 Layered 透明分层融合道具（`01f4356`，已重校准至 V5.1）**
   - 雪人与载礼雪橇作为独立透明 PNG 微曲面资产贴合 V5.1 `clearingPlane`，配动态接触阴影与雪夜冷暖环境校色，无贴纸感与浮空感（已终止 GLB 路线迭代，保留 `propMode=glb` 仅作历史回退）。
5. **V5.0 六项户外轻交互（`4a718a8`，已全量迁移并通过 V5.1 验收）**
   - **雪人**：点击歪头、身体微晃、围巾随动、抖落积雪 + 轻柔音效，自动复位。
   - **载礼雪橇**：点击贴雪面短距滑行、惯性微晃、扬起雪粉 + 阴影同步 + 滑雪音效，平滑回位。
   - **前景双煤油灯**：左右独立熄灭与复燃，Spark `dyno` 联动压暗原生烘焙火光与雪地暖反光（2.5D 模式同步支持遮罩压暗）。
   - **圣诞木牌**：Spark `dyno` 原生点云微晃 + 花环滞后随动 + 积雪抖落，Z 深度严格隔离不牵连右煤油灯。
   - **左侧长椅**：进入静谧观赏模式（镜头平缓移至安全视锥内聚焦圣诞树与雪院、非必要 UI 淡出、提供明确退出按钮并平滑复原）。
   - **空旷夜空**：点击触发暖白流星，具备冷却防刷屏与拖拽/手势防误触。

### 9.2 室内与底层通用能力基线（受保护）

- `Vintage Noel` 室内小屋（3DGS + 2.5D、壁炉/热点/手势/相册/心愿单）持续保持零回归稳定状态。
- 跨端音频、手势识别（Air Trackpad + Clutch + Pinch Lock）、IndexedDB 照片持久化与单引擎切换卸载机制运行正常。

---

## 10. Upcoming Roadmap & Current Boundaries（后续路线图与暂缓边界）

以下模块已明确纳入整体规划，但在当前 `89d13fa` 节点**尚未开始开发**，后续按用户指令分阶段推进，未接到明确需求前不得擅自扩范围实施：

1. **Hybrid 圣诞树完整消融与重生动画**：打通 `Quiet（实体云杉） → Bloom（枝叶边缘消融转为 40K 星河粒子） → Deconstruction / Memories → Gather（粒子聚合并重生实体枝叶）` 的无缝衔接。
2. **室外木屋入口 ↔ Vintage Noel 室内空间转场**：点击木屋门廊/入口触发镜头推进与自然转场，严格遵循单引擎干净卸载隔离红线。
3. **室内礼盒开盖与祝福/彩蛋交互**：保持室外礼盒已移除/不交互的边界，将开盒与隐藏内容交互聚焦在室内体验。
4. **Secret Attic（秘密阁楼）**：室内壁炉机关解锁的第三空间，与室外已预留独立控制的阁楼窗形成空间叙事呼应。
5. **真实移动设备硬件 QA 复核**：V5.1 性能与触摸验证目前在 Playwright / Windows 无头 Chrome 模拟环境完成，尚待真实 iOS Safari 与 Android Chrome 实机复核 SPZ 首屏加载耗时、内存峰值、真机帧率与触摸热区手感。

---

## 11. Frozen Assets & Current Priorities（资产保护与当前优先级）

### 已冻结的稳定资产（未经明确指示禁止改动）

- `public/scenes/outdoor_v5_1/` 双端母图、SPZ、2.5D、深度遮罩与 3 扇实存窗贴图。
- `public/scenes/outdoor_v4/` 与 `OutdoorV4HybridSpruce.tsx` 的 Hybrid 树体造型、灯带、树顶星及树干底部积雪包边融合。
- `public/scenes/outdoor_v3/`（V5.0 回退底图/SPZ 及雪人/雪橇分层资产）与 `public/scenes/outdoor_v2/` 回退入口。
- `Vintage Noel` 室内小屋全部代码与资产。

### 当前待推进优先级

1. **真机实测收尾**：在真实 iOS / Android 设备上复核 Outdoor V5.1 画面、6 项轻交互触控与性能表现，如有真机专属兼容问题优先修复。
2. **按用户确认切入下一正式 Phase**（候选顺序：`Hybrid 树消融与重生动画` / `木屋室内外空间转场` / `室内礼盒开盖与彩蛋交互` / `Secret Attic 秘密阁楼`）。

---

# Final Principle

Christmas Wonderland 的目标不是单纯堆砌特效，而是创造一个让人愿意停留、探索并感受到温暖节日氛围的数字圣诞世界。

**视觉统一性 > 单个特效的复杂程度。**

**完整体验 > 单一页面的视觉炫技。**

**稳定的交互 > 不必要的技术复杂度。**

所有美术、架构与开发决策均应围绕这三条核心原则展开。
