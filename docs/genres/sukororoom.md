# Sukoro-room（数コロ部屋）

## 规则

1. 在一些格子中填入 1～4 的数字（部分数字已给定）。
2. 每个数字 = 其上下左右相邻格子中**填有数字的格子数**。
3. 盘面被粗线分成若干房间。每个房间要么全部填数字，要么全部为空。
4. 同一房间内的数字互不相同。
5. 所有填了数字的格子上下左右连通。

## 出处与冷门度

- 出处：《パズル通信ニコリ》130 号（数コロ Sukoro 的房间变体）。
- Puzzle Square JP 投稿数：**3**（本体 Sukoro 也只有 83 道，本身就冷）。
- 本体 Sukoro 已有 cspuz 求解器（`sukoro.rs`），本变体为新增。

## 数据

- pzpr pid：`sukororoom`（脚本 `sukoro`）
- URL 格式：`sukororoom/<w>/<h>/<border><number10>`
  - border：水平粗线 `ceil((w-1)*h/5)` 个 base32 字符 + 垂直粗线
    `ceil(w*(h-1)/5)` 个字符（各 5 bit 一组，组内高位在前）。
  - number10：每格 1 字符，`0-9`=数字、`.`=「?」、`a-z`=跳格。
- 官方样例 URL：`https://puzz.link/p?sukororoom/5/5/4vjbtnfpb3i2i3b`

## 求解器

- cspuz 实现：`cspuz_core/cspuz_rs_puzzles/src/puzzles/sukororoom.rs`
- 编码要点：每格整数变量 0..4（0=空）；给定值固定；
  相邻格 `is_num = (值>0)`，数字格要求 `相邻 is_num 计数 == 值`；
  房间内"全有数/全空"用 `is_num` 一致性约束；
  房间内数字互异用两两不等；
  数字格整体连通用 `active_vertices_connected_2d`。
