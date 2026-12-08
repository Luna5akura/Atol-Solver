# Dotchi Dotchi Loop（ドッチドッチループ）

## 规则

1. 在格子与格子之间画线，形成一个单一的环路（不分支、不交叉）。
2. 盘面被粗线分成若干区域。每个区域内，环路必须二选一：
   要么经过区域内**全部黑圆且不经过任何白圆**，
   要么经过区域内**全部白圆且不经过任何黑圆**。
3. 每个区域至少有一个圆被环路经过。
4. 环路经过白圆时直行，经过黑圆时拐弯。

## 出处与冷门度

- 出处：Puzzle Square JP 社区（dotchi ドッチループ 的进阶版）。
- Puzzle Square JP 投稿数：**4**。
- 本仓库已有完整实现（前端 UI、判定、cspuz 求解器、wasm 验证），
  详见项目记忆 `dotchi2-solver`。

## 数据

- pzpr pid：`dotchi2`（脚本 `country`）
- URL 格式：`dotchi2/<w>/<h>/<borders><circles>`
  - borders：水平粗线与垂直粗线**分别**编码（各按行优先位流、每 5 bit
    一组 base32、组内高位在前、各自补零到整组）。
  - circles：base27 每 3 格一组（1=白圆、2=黑圆）。
- 已知真实 URL：`https://puzz.link/p?dotchi2/3/3/00i0306`

## 求解器

- cspuz 实现：`cspuz_core/cspuz_rs_puzzles/src/puzzles/dotchi2.rs`（已完成）
- 编码要点：格度数 0/2；白圆被过 → 直行、黑圆被过 → 转弯；
  每区域 `(全黑无白) ∨ (全白无黑)` 且至少一圆被过；
  连通性 `active_vertices_connected_2d`。多解盘面返回合并解。
