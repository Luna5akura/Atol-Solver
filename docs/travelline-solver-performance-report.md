# travelline 求解器性能优化报告

日期：2026-12-07（第一轮）→ 2026-12-08（第二轮 order 编码重写 + 第三轮里程碑折叠）
范围：`cspuz_core/cspuz_solver_backend/src/custom_travelline.rs`（求解器本体）、
`cspuz_core/cspuz_core/src/integration.rs` + `cspuz_core/cspuz_rs/src/solver/mod.rs`（公共事实计算框架）、
`cspuz_core/cspuz_solver_backend/bench_cases/`（新增基准工具与用例）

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
