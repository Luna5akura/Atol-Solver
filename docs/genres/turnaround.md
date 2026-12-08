# Turnaround（ターンアラウンド）

## 规则

1. 在格子与格子之间画线，形成一个**单一的环路**（不分支、不交叉）。
2. 环路必须经过所有数字格。
3. 每个数字 = 环路在该数字格**及其前后相邻的两格**（共三格）内
   拐弯的次数（0～3）。
   某格"拐弯"指环在该格的两条线互相垂直（直行不算）。
4. 可选变体（URL 带 `f` 标志）：环路必须经过**所有**格子。

## 出处与冷门度

- 发明者：Ivan Adrian Koswara（chaotic_iak）。
- Puzzle Square JP 投稿数：**3**。

## 数据

- pzpr pid：`turnaround`
- URL 格式：`turnaround/[f/]<w>/<h>/<number16>`
  （number16：`.`=「?」、`g-z` 跳格；`f` 为可选标志段）
- 官方样例 URL：`https://puzz.link/p?turnaround/5/5/h0g1l1g2l2g3h`

## 求解器

- cspuz 实现：`cspuz_core/cspuz_rs_puzzles/src/puzzles/turnaround.rs`
- 编码要点：格间边布尔变量（h_edge/v_edge），
  `active_edges_single_cycle` 保证单环（度 0/2 + 连通）；
  每个数字格：枚举其两条入边的 6 种配对，
  对每种配对加约束 `配对成立 → 数字 == 三格拐弯数之和`；
  "该格是否拐弯"= 该格的两条边是否垂直（对边成对 → 直行，邻边成对 → 拐弯）。
  `f` 标志时每个格度数为 2。
