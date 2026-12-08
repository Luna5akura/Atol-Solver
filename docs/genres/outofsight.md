# Out of Sight

## 规则

1. 把盘面的一些格子涂黑。涂黑的格子不能上下左右相邻。
2. 所有未涂黑的格子上下左右连通。
3. 箭头（带颜色的数字+方向）与同色符号（带颜色的数字）是给定线索。
   若箭头格未被涂黑，则沿箭头方向的射线上，
   **不能出现未涂黑的、颜色（数字）相同的符号**。
   射线上被涂黑的格子不阻挡视线（可以"看过去"，但黑格本身不算符号）。
4. 箭头格允许被涂黑（此时该箭头不再生效）。

## 出处与冷门度

- 发明者：Palmer Mebane（美国解谜选手）。
- Puzzle Square JP 投稿数：**2**。
- 属于 yajikazu 家族（脚本实现复用），注意与 yajikazu 的区别：
  yajikazu 数的是射线上黑格数，Out of Sight 禁止的是射线上同色符号。

## 数据

- pzpr pid：`outofsight`（脚本 `yajikazu`）
- URL 格式：`outofsight/<w>/<h>/<ArrowNumber16>`
  - ArrowNumber16 每格：`+`=空；`0-4`+一位十六进制（数字，`.`=「?」）；
    `5-9`+两位十六进制（方向=该位-5）；`-`+1 位方向+3 位数字；
    `a-z`=跳格。
- 官方样例 URL：`https://puzz.link/p?outofsight/5/5/a2201b4141b01a12e1131b12a4242`

## 求解器

- cspuz 实现：`cspuz_core/cspuz_rs_puzzles/src/puzzles/outofsight.rs`
- 编码要点：涂黑变量 + 相邻禁止 + 未涂黑连通 + 至少一黑格；
  对每个箭头与其射线上的每个同色符号格 c：
  `箭头未涂黑 ∧ c 未涂黑 → 禁止`（直接生成二元子句）。
