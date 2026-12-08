# travelline 求解器性能优化报告

日期：2026-12-07（第一轮）→ 2026-12-08（第二轮，order 编码重写）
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
| 20x20 order | 731 ms | 466 ms | 385 ms |
| 20x20 order+ice（交叉可发生） | **>120 s / OOM 被杀** | — | **153 ms** |
| 20x20 order+full | — | — | 153 ms |
| 20x20 部分 order（200 个顺序格） | **>120 s** | — | **~420 ms** |
| 16x16 部分 order（128 个顺序格） | **>45 s** | — | **~150 ms** |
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

### 第二轮（order 编码重写，本轮）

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
  难度，与编码方式关系不大；真实谜题的 order 线索数量少且沿解路径分布，
  fixture 与常规盘面全部在毫秒级。若未来需要覆盖该场景，可考虑：
  (a) 为 facts 首解加葡萄糖中断式时间预算（wasm 无线程，不可行）；
  (b) 更强的顺序专用传播（例如段距离下界）；均为研究性工作。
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
