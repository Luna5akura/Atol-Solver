# Smullyanic Dynasty

## 规则

1. 把盘面的一些格子涂黑。涂黑的格子不能上下左右相邻。
2. 所有未涂黑的格子上下左右连通。
3. 数字格周围 3×3 范围（含自身，贴边时取盘面内的部分）称为该数字的"领域"。
4. **未涂黑**的数字 = 其领域内涂黑格的数量（必须说真话）。
5. **被涂黑**的数字 ≠ 其领域内涂黑格的数量（必须说谎）。
   （注意：数字格本身若被涂黑，也计入数量。）

## 出处与冷门度

- 发明者：Zotmeister（美国解谜作者）。
- Puzzle Square JP 投稿数：**3**。
- 属于 context 家族（脚本实现复用），因此 pzpr 的判定清单里
  同时挂有 context 系检查，但 `@pid` 后缀的检查只在对应题型生效，
  实际生效的即上述四条。

## 数据

- pzpr pid：`smullyan`（脚本 `context`）
- URL 格式：`smullyan/<w>/<h>/<number16>`（`.`=「?」、`g-z` 跳格）
- 官方样例 URL：`https://puzz.link/p?smullyan/5/5/1122120322233212322211112`

## 求解器

- cspuz 实现：`cspuz_core/cspuz_rs_puzzles/src/puzzles/smullyan.rs`
- 编码要点：涂黑变量 + 相邻禁止 + 未涂黑连通 + 至少一黑格；
  对每个数字 n：`领域内黑格数 count`，
  `未涂黑 → count == n`，`涂黑 → count != n`。
