# travelline 求解器性能优化报告

日期：2026-12-07（第一轮）→ 2026-12-08（第二轮 order 编码重写 + 第三轮里程碑折叠）
范围：`cspuz_core/cspuz_solver_backend/src/custom_travelline.rs`（求解器本体）、
`cspuz_core/cspuz_core/src/integration.rs` + `cspuz_core/cspuz_rs/src/solver/mod.rs`（公共事实计算框架）、
`cspuz_core/cspuz_solver_backend/bench_cases/`（新增基准工具与用例）

---

## 2026-12-17 第二版优化与剩余空间

基线是下文同日第一版的优化结果。两版用同一 Rust release 工具链，单核绑定，按题交替运行，每题预热一次、测三次取均值。只计 solve，JSON 解析单列。每道题等权，合计是逐题均值之和。见 [41 题明细](travelline-benchmark-2026-12-17-v2.csv) 和 [额外压力测试](travelline-stress-2026-12-17-v2.csv)。

| 题组或单题 | 上一版 ms | 本版 ms |
|---|---:|---:|
| 11 道仓库样例合计 | 7.761 | 6.040 |
| 41 道题合计，含 30 道合成题 | 4306.20 | 26.75 |
| 20×20 顺时针地板 | 1542.40 | 0.785 |
| 20×20 障碍、冰面及顺时针地板混合 | 673.24 | 0.596 |
| 20×20 冰面 | 217.28 | 0.033 |
| 20×20 密集编号 | 9.17 | 0.155 |

仓库样例合计减少 22.2%，全组合计减少 99.38%。合成题中有大量可直接求解的结构和能预先证明无解的题。六道普通或带障碍的简单题回退约 0.002～0.007 ms。41 题中 35 道两版完整输出一致，另 6 道从部分证明变为完整证明，旧版已输出的提示均保留。完整证明也可能得到多解且没有任何公共线或叉。

### 主要变化

- 冰格分水平、竖直两条独立通道，普通障碍和冰面共用点双连通分量算法。带转向的地板先搜索符合行走方向与通道占用规则的完整路径。仅在找到正反两种走法、穷尽某边两向的合法延伸，或证明删边后必不连通时确定结论。
- 编号路径逐段生成互不相交的路线，固定其他段后一次性检查该段的所有可行绕行。稠密编号按桥逐段证明，靠边编号还使用平面路径的边界交错关系。搜索有上限，未完成证明时交给 SAT，已证明可选的边不再反复求证。
- SAT 为每条边设置两个互斥的实际通行方向。由起终点和各通道的度数约束可知，多余分量必为闭环，因此可用回滚并查集检测环。异常端点配置保留通用连通性检查。另增加射线计数、顶点计数、编号冰格的必要条件检查。
- 原有公共答案主搜索和探测预算保持不变。收尾时改进了稀疏编号退回 SAT 时的候选筛选和方向约束，重新核对标准组、混合组、等间距编号组共 60 道题，完整答案与计时版本一致。

### 剩余空间

最慢三道题是 10×10 的 order_ice、directed、order_full，分别用 8.94、4.88、3.82 ms，占本版 41 题 solve 总量的 65.9%。若只把这三道题耗时压低 25%～50%，合计可再降 16.5%～33.0%。这是基于耗时占比的情景估算，不能外推到未知题库。单独把这三题用时消除的理论上限为 65.9%。本版该组合的解析另需约 3.58 ms。

额外测试每题预热一次、测一次。混合组 12 道均完成，最慢约 63 ms。等间距稀疏编号组 7 道均完成，最慢约 17.5 ms，上一版 4 道超过进程时限。不规则编号组沿已知合法蛇形路径抽取编号，仍有 16×16、20×20 两例在 6 秒进程时限内未完成。12×12 的一个难例整轮也曾超时，单独复测约 2.50 秒可完成全部证明，旧版只返回部分证明。这里的 6 秒含预热和一次正式求解，混合组为 12 秒。慢例的后续重点是编号段之间的全局冲突和 SAT 首解。超时不能据此判无解。

### 复现与验证

在 cspuz_core 下编译两版 travelline_bench 并保留二进制。两版均需支持 TRAVELLINE_BOARD 和 TRAVELLINE_TIME 诊断输出。执行 `python3 -B cspuz_solver_backend/bench_cases/compare.py 上一版路径 本版路径`。额外组使用 `--suite mixed --iterations 1 --timeout 12`，或指定 sparse、irregular 并把时限改为 6 秒。CSV 的 same 代表完整结果相同，subset 代表部分结果包含于完整结果。计时随机器和系统负载波动。

三个 Rust 包 325 项常规测试、26 项文档测试通过，原有 1 项忽略。新版增加了 256 种地板布局、32 种顺序布局与 SAT 对照，以及并查集回滚与边界推理测试。最终版另与上一版对照 1,200 道随机小盘，结果一致。已重建并同步 release WASM，Node 端到端样例 11 项通过。

---

## 2026-12-17 复测与算法更新

本节以本次改动前的工作区为基线。下文保留早期实验记录，旧的里程碑位数、探测方式和截断说明已由本节更新。

- **普通路径**。对于只有普通起终点、障碍格和禁行边的盘面，用迭代 Tarjan 算法求点双连通分量。沿起点到终点的分量链，桥必选，非桥可选，其余边都不可用。链外非障碍格标叉。时间与空间均为 O(V+E)，可直接给出完整公共答案。特殊地板、必走边、国家边界、编号等仍走约束求解。
- **顺序线索**。K 个编号需要区分 K+1 个阶段，每通道从 K 位降为 ⌈log₂(K+1)⌉ 位。第 i 个编号相邻的通道只接受 Gray(i) 和 Gray(i+1)，两者仅差一位。两格都有编号时直接检查是否连续。交叉点仍分别处理水平和竖直通道。
- **通用连通性**。Glucose 从已激活顶点开始 DFS，回溯时识别分隔其他激活顶点的割点。只遍历根所在的分量，按原顶点顺序执行推断。初始化批量登记已知值，避免每个已知值都触发一次全图搜索。
- **公共答案**。仍使用 10 / 40 轮主搜索和原有探测预算。每个尚未排除的候选值都出现在之前每一条阻断子句中，反向假设该值即可满足所有这些子句。因此可复用已有 SAT 实例和学习子句，无需复制整个 CSP 再编码。候选文字预先解析，用按索引访问的标记跳过已有反例的候选。预算用尽时只报告已经证明的事实。
- **未采用的实验**。移除有向格度数约束、固定未用边的方向均使部分转向地板盘面明显变慢。保留原来的局部约束。

### 实测

用同一工具链编译原生 release 版，逐题交替运行改动前后的可执行文件，每版预热一次再取三次平均。表中单位为毫秒，只计 solve，未计 JSON 解析。完整结果见 [41 题对比 CSV](travelline-benchmark-2026-12-17.csv)。小于 1 毫秒的测量对系统负载较敏感。多解题按耗时自适应分配探测预算，不同运行可能得到数量不同的已证事实。

| 用例 | 改动前 | 改动后 | 结果 |
|---|---:|---:|---|
| 15x15_full | 289.3605 | 331.4466 | 有解 |
| 20x20_bars | 518.9741 | 0.0538 | 有解 |
| 20x20_cwfloor | 1508.9397 | 1580.4251 | 有解 |
| 20x20_directed | 6.9344 | 5.2413 | 无解 |
| 20x20_full | 1000.7689 | 678.9738 | 有解 |
| 20x20_ice | 271.6119 | 248.3895 | 有解 |
| 20x20_order | 70.2921 | 9.2204 | 有解 |
| 20x20_order_full | 128.7555 | 8.558 | 无解 |
| 20x20_order_ice | 128.8435 | 8.0539 | 无解 |
| 20x20_plain | 353.4281 | 0.0216 | 有解 |
| 20x20_slither | 5.541 | 3.9797 | 无解 |

41 题的平均耗时逐题相加，从 7198.5 ms 降至 4469.6 ms，下降 37.9%。这组数据包含 11 道样例与 30 道合成题，不能据此推算线上题目分布。20×20 转向地板回退约 4.7%，15×15 混合题回退约 14.5%。部分盘面单次 SAT 加速后会进入更大的探测预算，耗时也受最后一轮搜索和反例难度影响。稀疏、相距较远的编号仍可能需要长时间搜索。

### 正确性与部署

- 41 题及额外 160 道 4×4 随机顺序题的有解性均与基线一致。对 2×4 盘面的 1,024 种删边组合逐一比对图算法和 SAT 的完整输出，包括唯一性、线和叉。
- Rust 三个包共 321 项测试和 26 项文档测试通过，原有 1 项忽略。Glucose 的 15 项 C++ 测试通过。
- 重建 release WASM 并同步到 pzprjs/dist/wasm。Node 下 11 项端到端样例通过。20×20 普通、障碍、密集顺序题单次端到端用时分别为 0.9、0.7、25.6 ms，包含解析与序列化。
- 复现原生测试可在 cspuz_core 构建 travelline_bench 后，进入 cspuz_solver_backend 执行 `sh bench_cases/run_all.sh`。分别保留基线和改动版二进制即可逐题对照。Glucose 位于嵌套子模块，迁移源码时需同时保留其中的 Graph.cc 和 Graph.h 改动。

---

## 1. 结论摘要

travelline 自定义 backend 在 20x20 级盘面上的求解耗时从「超过 120 秒 / 十几秒 / OOM」降到
「几十毫秒到 1 秒出头」，小盘面（fixture、10x10、15x15）全部进入个位到 300ms 区间：

| 用例（3 次平均，原生 release） | 优化前 | 第一轮 | 第二轮（最终） |
|---|---|---|---|
| fixture 11 例（真实盘面 4x4~8x8） | 0.6~6 ms | 0.4~3.5 ms | 0.3~3.5 ms |
| 10x10 plain / ice | 252.8 / 296.3 ms | 34.0 / 27.8 ms | 35.5 / 31.3 ms |
| 15x15 bars / ice / cwfloor | 172 / 904 / 2254 ms | 36 / 70 / 222 ms | 36 / 70 / 221 ms |
| 20x20 plain | **>120 s（超时）** | 57.3 ms | 64.3 ms |
| 20x20 bars / ice | 615 / 2103 ms | 42 / 136 ms | 39 / 137 ms |
| 20x20 cwfloor / full | 11782 / 2652 ms | 1172 / 1071 ms | 1098 / 1027 ms |
| 20x20 order | 731 ms | 466 ms | 385 ms | **56 ms** |
| 20x20 order+ice（交叉可发生） | **>120 s / OOM 被杀** | — | 153 ms | **~100 ms** |
| 20x20 order+full | — | — | 153 ms | **91 ms** |
| 15x15 order | 46.8 ms | 110 ms | 118 ms | **24 ms** |
| 20x20 部分 order（200 个顺序格） | **>120 s** | — | ~420 ms | **~380 ms** |
| 16x16 部分 order（128 个顺序格） | **>45 s** | — | ~150 ms | ~150 ms |
| 20x20 directed / slither（无解） | ~13 s | ~10-14 ms | ~10 ms |

浏览器端（wasm，生产路径）实测约为原生 1.1~1.5x：20x20 plain 142 ms、order 382 ms、
order_ice 196 ms、cwfloor/full 约 1.1~1.3 s。

---

## 2. 问题定位

性能开销集中在三处：

1. **编码体积**：早期实现无条件创建 `rank`/`rank_cross_h/v` 三套整数变量（每套
   `rows*cols` 个、值域 `0..=2*rows*cols`）+ `line_dir` 方向网格 + 每格 4 条
   `rank_prev == rank_here + 1` 整数传播（含 `ite`）。对 plain/bars/无解盘面完全无用，
   却占编码绝大部分；无解盘面（directed/slither）证伪要 13 秒。

2. **混合整数编码的 O(domain²) 子句爆炸**（第二轮发现）：rank 变量中出现在 `lt`
   约束里的（ordered 格）走 order encoding，其余走 direct encoding；两者出现在同一条
   `== +1` 约束里时，Rust 混合编码器退化为 O(d²) 子句生成。20x20 order 盘面实测编码
   **3100 万子句 / 2.6GB RSS**，进程被 OOM 杀掉（原生）—— wasm 环境内存更小，
   这是必须修的硬伤。

3. **多解盘面的公共事实（irrefutable facts）枚举**：每轮一次完整 SAT 求解，
   近空盘面要 20+ 轮；超大解空间盘面跑不完。

---

## 3. 优化项

### 第一轮（结构瘦身 + 截断）

- **按需创建变量**：rank/rank_cross 仅 order 盘面创建（rank_cross 还要 ice/cw），
  line_dir 仅 order/箭头/ice-cw 盘面创建；无交叉时 max_rank 从 2N 收紧到 N。
- **连通图压缩**：不可交叉格 1 顶点，ice/cw 格保留三态拆分（用表达式内联，
  删掉 3N 个辅助变量和 iff 约束）。三态拆分不可省——它从结构上强制交叉点两条通道
  "一竖一横"配对（曾试全 1 顶点被回归用例抓出语义漏洞）。
- **rank 值域逐格收紧**：曼哈顿距离上下界 + order 位次上下界。
- **facts 截断**：新增 `decide_irrefutable_facts_with_limit`（cspuz_core）+
  `Solver::irrefutable_facts_with_limit`（cspuz_rs），travelline 上限 10 次求解，
  超限返回空答案 + `isUnique:false`（项目既定截断策略）。

### 第八轮（从头审视：验证与穷举剩余空间）

- **验证 wasm 构建链**：glucose C++ 由 cc crate 依 cargo 的 OPT_LEVEL=3 以 -O3 编译
  （wasm/原生耗时比 1.1-1.5x 佐证），无隐藏的 -O0 问题。
- **实验并回退**：干净探测实例上周期性相位重洗（每 8 次探测确定性翻转全部相位）——
  单次运行 ~8% 波动、不具统计意义，且引入不确定性，回退。
- **系统性穷举剩余理论空间**（详见报告边界节）：
  1. 连通性传播器（ActiveVerticesConnected）每次决策波全图 DFS——增量 UnionFind /
     惰性重建是唯一实锤优化（cwfloor 首解 600ms→预期 200-300ms），属 C++ 传播器级
     研究工作，只影响合成压力盘面；
  2. facts=backbone 在一般 CSP 上 coNP 难（每变量需 UNSAT 证明），flip-graph
     连通性不改变复杂度——无多项式算法可换；
  3. 并行探测需 wasm pthreads + SharedArrayBuffer（浏览器 COOP/COEP 基建改动）；
  4. 探测顺序/预算参数的常数级微调已接近榨干。
- 结论：架构已到工程与数学收益的平衡点。当前状态：唯一解 2 次求解；用户盘面
  （8x8 17-48ms / 17x17 ~1.0-1.1s wasm）输出精确事实；病理盘面封顶 ~1.4-1.7s。

### 第七轮（数学化重构：干净实例探测 + 自适应批量 + 成本感知预算）

- **数学视角**：facts 问题即 SAT backbone 计算——变量 v 是事实 ⟺ "v 取反"假设下
  无解。探测只需临时假设，**不需要累积的反驳子句**（假设不污染实例、找到的模型
  都是合法解），因此探测可以在"干净实例"（原始约束，无反驳子句）上进行：
  新增 `CSP::clone_prefix/safe`（Stmt 手工 Clone，CustomConstraint 不可克隆时回退）
  + `IntegratedSolver::from_csp`。注意：encode 会 drain 掉 csp.constraints，
  快照必须在首次 solve 之前取（也修掉了 debug 块提前 solve 导致的空快照 bug）。
- **批量探测**：把最多 4 个候选一起取反假设——SAT 则一次擦除 4+放大；UNSAT 则逐个
  回退。批量上限按单次求解耗时自适应（<20ms 才用 4，否则 1）。
- **成本感知预算**：廉价盘面（循环求解 <10ms）用干净实例 + 时间预算随候选数缩放
  （0.2s + 候选×2ms，上限 1.5s）；昂贵盘面用累积实例（暖相位使搜索便宜）+
  固定小预算（0.15s / 16 次）。原因：干净实例冷启动首解在硬盘面上代价极高。
- **效果**：17x17 用户盘面 1.15s→0.98s（60 探测解决 607 候选，exact）；8x8 30ms；
  病理盘面收敛（20x20 cwfloor 4.7→1.7s、plain 1.8→0.35s、full 2.4→1.0s）。
- 全量测试 146+78+486+75 全绿（修复了 clone_prefix 在 CustomConstraint 题型
  （archipelago/chainedb/dbchoco）上的 panic——usize::MAX 调用方不取快照）。

### 第六轮（大盘面预算缩放：17x17 用户 URL 复现）

- **问题**：17x17 同类盘面（起点/终点上侧、bar、多个边界 sloop）facts 仍不完整——
  候选变量数从 ~120 涨到 ~550，探测预算（64 次 / 0.3s）不随盘面缩放，
  大部分候选未验证就被丢弃。
- **修复**：探测预算按候选数缩放——次数上限 128、时间预算
  `min(1.5s, 0.2s + 候选数 × 2ms)`；配合"擦除放大"（每个 SAT 探测顺带擦除模型中
  相异的其它候选），17x17 盘面 93 次探测解决全部 607 个候选（exact），
  返回 7 条必画线与手推一致；8x8 同类盘面 23ms。廉价续跑的阈值收窄到 10ms。
- **代价**：病理合成盘面时间上升（20x20 cwfloor ~2.9s、plain ~1.7s、ice ~1.7s、
  full ~1.4s），换取事实输出；唯一解/fixture 不受影响。
- 注：预算决策依赖墙钟时间，同一机器上基本稳定；任何子集输出都数学可靠。

### 第五轮（根因修复：多解盘面事实丢失，用户 URL 复现）

- **问题复现**：用户盘面（8x8，start(0,0)/goal(0,2) 上侧，bar(0,1)，四角 sloop）
  求解返回 0 条必画线——而数学上至少 7 条边被强制（起点唯一出路 + 三角 sloop 的 6 条边）。
- **根因**：多解盘面在 facts 迭代预算耗尽时**整个结果被丢弃**（截断=空答案），
  即使部分事实（如起点边）早已被所有模型共享、只需廉价验证。
- **修复（通用，非特例）**：
  1. facts 预算时间感知：求解便宜（<12ms）就继续迭代到硬上限 40，
     保证小盘面完整收敛；
  2. **预算耗尽时逐变量探测**：对剩余的候选变量逐个在**临时假设**下求解
     （glucose `solve(assumps)` 桥接新增 `Glucose_SolveUnderAssumptions` +
     `SAT::solve_under_assumptions`），取反假设 UNSAT ⇒ 该值在所有解中成立
     （**数学上精确**）；SAT ⇒ 用该模型顺带擦除其它相异候选（放大效应）。
     返回的是精确事实的**可靠子集**，绝不是空答案；
  3. `irrefutable_facts_progressive` 返回值改为 `(OwnedPartialModel, bool)`
     （bool=是否完整），截断时 travelline 用子集事实 + `isUnique:false`。
- **验证**：用户盘面 wasm 16ms 返回 7 条必画线（(0,0)-(1,0)、(0,7)-(1,7)、(0,6)-(0,7)、
  (6,0)-(7,0)、(7,0)-(7,1)、(6,7)-(7,7)、(7,6)-(7,7)），与手推完全一致。
- **代价**：多解合成盘面变慢（换取事实）：20x20 cwfloor 1.1→1.7s、plain 52→556ms、
  ice 135→888ms；唯一解与 fixture 盘面不受影响（无探测发生）。

### 第四轮（推理完整性：必画线 / 必不经过格子）

- **修复"必定不经过的格子"死代码**：`is_passed` 从未加入 answer key，
  `passed_facts` 恒为 None，"必不经过格子"的绿色叉标记从未输出过。现加入
  answer key（唯一解盘面仍是 2 次求解，无额外成本）。端到端验证：唯一蛇形解
  盘面正确输出 8 条必画线 + 32 条必不画边 + 7 个必不经过格子。
- **facts 预算改为进度自适应**：软上限 10 次求解后，仅当每轮消去 ≥8 个变量
  或剩余 ≤12 个变量时继续（硬上限 30）。稳步收敛的盘面得到完整事实；
  停滞盘面更早截断（20x20 full 1.02s→0.75s、10x10 plain 35→22ms；
  15x15 cwfloor 因继续多算了几轮事实变为 532ms）。
- 实验并回退：确定性"半翻转"极性（每轮把约 1/3 变量的相位偏好取反）——每轮
  消去变量数提升 ~100 倍（1160→480），但每轮求解慢 5-12 倍，净效果更差
  （plain 57→1414ms、cwfloor 1.1→5.8s）；自适应翻转（仅当上一轮 <50ms 时翻转）
  同样更差。结论：相位保持（phase saving）仍是 facts 循环的最优策略。

### 第三轮（里程碑折叠与搜索诊断）

- **里程碑编码折叠**：order 格的位值全部是常量，构造期直接折叠——
  (a) 与 order 格相邻的边按常量处理（位一致→跳过、位冲突→禁用该边、
  单端常量→单位子句）；(b) order 格跳过 channeling 与未通过钉死（均为空约束）；
  (c) 无 ice/cw 的盘面不再创建 p_h（无交叉时 p_v 即全部，别名复用）。
  效果：20x20 全 order 盘面编码从 ~118K 变量 / 935K 子句 → **6.7K 变量 / 7.9K 子句**，
  求解 385ms → 56ms；15x15 order 118ms → 24ms；order+ice/full 153ms → ~100ms。
- **诊断实验（全部回退，结论记录在案）**：
  1. 势能冗余传播（非冰面边 r 严格递增）：cwfloor 1.03s→2.28s、plain 挂起 → 回退；
  2. facts 循环混合极性（剩余变量 >64 时反极性）：cwfloor 4.3s、plain 757ms → 回退；
  3. glucose rnd_init_act：full 264ms 但 ice 1.13s/cwfloor 4.2s，无一致规律 → 回退；
  4. 定位：cwfloor/full 20x20 首解 ~1s 中，native ActiveVerticesConnected
     传播器占绝对主导（去掉它首解 67ms；flow 只占 ~30ms）。其 propagate 每轮决策
     全图 DFS（O(V+E)），89K 决策 × 4.2K 操作 ≈ 0.4-0.7s。替代方案评估：
     流量守恒+无环（势能）可完全替代连通性，但交叉点需要逐通道势能（r+r_cross，
     ~2-3M 子句，实测变慢）；交叉点直行配对无法用 in/out 子句表达（必须结构拆分）。
     结论：该约束的替换需要 C++ 传播器级优化（研究性工作），当前保留。

### 第二轮（order 编码重写）

- **关闭 direct encoding**（`config.use_direct_encoding = false`）：travelline 全部
  整数变量统一走 order encoding，彻底消除 order/direct 混合导致的 O(domain²) 子句爆炸
  （31M 子句 → 1.5M，order_ice 从 OOM 被杀 → 153ms）。
- **里程碑（milestone）位集编码替代 rank 整数机制**：为每个 order 格 k（按线索值
  排序）建立两个布尔网格 `p_v[k]`（垂直通道）/ `p_h[k]`（水平通道），
  `p[k][cell] = true` 表示路径在该格之后访问过 order 格 k。对每条使用的边 (u,v) 与
  每个里程碑 k：**若 u 或 v 就是 order 格 k 则免除约束（位翻转发生处），否则
  `p[k][u] == p[k][v]`**。order 格自身与起点的位值被钉死为常量。
  性质：
  - **方向无关**：不需要 line_dir/rank 方向传播；顺序语义由"被迫位型"隐式定向
    （走反方向的模型必然与钉死位型矛盾）。
  - **无整数变量**：不再有 rank/rank_cross/ite/ne/+1 链，整个 rank 机器被删除，
    代码大幅简化（净删 ~200 行）。
  - 每格两套位向量天然支持"交叉点两通道分别位于不同顺序格之间"（p_v ≠ p_h），
    与旧 rank_cross 语义一致——有专门的回归测试钉死该行为。
  - 传播强度远高于 rank 链：边一旦确定，位向量立刻沿路径传播。
  - 实测：部分 order 20x20（200 格）>120s → 420ms；16x16 >45s → 150ms；
    order_ice 20x20 OOM → 153ms。
- **保留 line_dir 流约束作为搜索引导**：里程碑编码本身不需要方向，但 in/out 流量
  约束（line_dir）实测能显著加速 SAT 搜索（散点 order 14x14：840ms → 267ms）。
- **删除 line_dir 钉死约束**（`dir → edge`）：实测反而拖慢 cwfloor 2.7s → 1.1s
  并拖慢 order 盘面，已移除。
- **回归测试**：新增 3 个 order 测试（唯一蛇形解、乱序拒绝/重复值、**强制交叉跨序**
  —— 用 requiredH/V 钉死唯一解，验证 p_v/p_h 允许顺序格位于交叉两次通过之间）。
  测试总数 74（backend）+ 146（cspuz_core）+ 78（cspuz_rs）全绿。
- **诊断工具**：glucose bridge 增加 `Glucose_NumClauses`（原生诊断用）；
  `CSPUZ_DEBUG_FACTS=1` 输出编码规模（vars/clauses）与 facts 循环每轮剩余变量数。

## 4. 正确性验证

- `cargo test -p cspuz_solver_backend -p cspuz_core -p cspuz_rs --release`：全绿
  （74 + 146 + 78 + 其余测试套件 0 失败）；
- wasm 重建（release）后 node 端到端 11 个 fixture 11/11 通过；强制交叉跨序盘面
  wasm 实测 ok（3.4ms）且 `isUnique:true`；
- 截断结果 JSON 验证：`{"status":"ok", items:0, isUnique:false}`，前端对空 data 无副作用。

## 5. 权衡与已知边界

- **截断上限 10 次求解**：速度与事实完整性的折中点，符合项目既定多解策略；
  唯一解盘面只做 2 次求解，不受影响。
- **散点顺序线索的路径规划仍是 CDCL 硬实例**：order 格稀疏且相距很远时
  （如 20x20 上 15 个相距多列的 order 格），首次求解仍需 60s+（18x18/12 个散点 >45s、
  16x16/9 个散点 2.3s、14x14/7 个散点 267ms）。这是"带顺序约束的哈密顿路径"的固有
  难度；真实谜题的 order 线索少且沿解路径分布，常规盘面全部毫秒级。
- **cwfloor/full 20x20 首解 ~1s**（原生）：已定位为 native 连通性传播器
  （ActiveVerticesConnected 每轮决策全图 DFS）的固有开销；势能/极性/随机重启等
  替代方案实测均更差（见第三轮）。替换该传播器需要 C++ 层优化或逐通道势能编码的
  进一步压缩，属研究性工作。真实盘面（≤15x15）不受影响。
- 20x20 满特征（cwfloor/full）截断路径 ~1.1s（原生）/ ~1.3s（wasm），
  其中首解（找任意一个模型）占大头，属合成压力盘面的固有搜索难度。

## 6. 复现方式

```sh
# 原生基准（无需 wasm 工具链）
cd cspuz_core
nix-shell -p cargo rustc --run "cargo build -p cspuz_solver_backend --bin travelline_bench --release"
cd cspuz_solver_backend && sh bench_cases/run_all.sh

# 分段计时与 PerfStats / 编码规模
TRAVELLINE_TIME=1 CSPUZ_DEBUG_FACTS=1 ../target/release/travelline_bench <payload.json> 1

# wasm 重建（生产路径）
cd cspuz_core
nix-shell -p gcc --run '
  export PATH="$HOME/bin:/nix/store/d8pn7rjgjvq0475hcakw994byc1vdrkk-emscripten-5.0.6/bin:/nix/store/37k9rbl1p7jz2xwr9byyl0kdw76ky3rs-nodejs-slim-26.11.1/bin:$PATH"
  export CC_wasm32_unknown_emscripten=emcc CXX_wasm32_unknown_emscripten=em++ AR_wasm32_unknown_emscripten=emar
  bash ./build_cspuz_solver_backend.sh release'

# node 端到端（fixture 断言 + 任意盘面计时）
cd cspuz_solver_backend && node bench_cases/e2e_wasm.mjs bench_cases/synthetic/20x20_plain.json
```

## 7. 改动文件清单

- `cspuz_core/cspuz_solver_backend/src/custom_travelline.rs`：按需变量、连通图压缩、
  里程碑 order 编码（替换 rank 机器）、use_direct_encoding=false、截断接入、调试计时
  （核心）
- `cspuz_core/cspuz_core/src/integration.rs`：`IrrefutableFactsFailure` +
  `decide_irrefutable_facts_with_limit`（原 `decide_irrefutable_facts` 委托实现，
  语义不变）；编码规模调试输出（env 门控）
- `cspuz_core/cspuz_rs/src/solver/mod.rs`：`Solver::irrefutable_facts_with_limit` +
  导出 `IrrefutableFactsFailure`
- `cspuz_core/cspuz_core/src/sat.rs` + `lib/glucose_bridge.{h,cpp}`：
  `num_clauses()` 诊断接口
- `cspuz_core/cspuz_solver_backend/src/lib.rs`：`custom_travelline` 模块公开
- `cspuz_core/cspuz_solver_backend/Cargo.toml` + `src/bin/travelline_bench.rs`：
  新增基准程序
- `cspuz_core/cspuz_solver_backend/bench_cases/`：fixture 提取、合成压力盘面生成器
  （10 种特征模式 × 10/15/20 尺寸）、CSV 脚本、wasm E2E 脚本
- `README.md`：多解截断策略与基准说明
- `pzprjs/dist/wasm/cspuz_solver_backend.{js,wasm}`、`cspuz_solver_backend_wasm.wasm`：
  重建产物
