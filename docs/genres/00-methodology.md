# 选题方法（Methodology）

## 数据源

1. **本仓库 pzprjs 注册表**（`pzprjs/src/pzpr/variety.js`，329 个题型 pid）
   —— 项目所能实现的题型宇宙。
2. **Puzzle Square JP 题材库**（`bay-puz/psjp` 镜像：
   `data/kind.json` 1073 个题材的中日英文名 + `data/puzzle_list.md` 每个题材的投稿数）。
3. **puzz.link 托管名单**（robx/pzprjs 的 variety.js）—— 国际主流平台托管与否。
4. **pzpr-samples 官方规则文本**（`pzprjs/dist/js/pzpr-samples/<pid>.js` 的
   `addRules(...)`，含英日双语规则与 `history` 出处字段）。

## 冷门度定义

以 Puzzle Square JP 投稿数为第一排序键（客观、可复核），辅助条件：

- 非ニコリ定番（ぬりかべ、ましゅ等主流题型排除）；
- 英文资料稀缺（无英文 wiki 条目或仅极少量覆盖）；
- 出处只有一种：**《パズル通信ニコリ》某一期的一发屋**，或**个人发明家的孤品**。

## 交叉验证

把本仓库 329 个 pid 与 PSJP 题材库按名称匹配（294 个命中），按投稿数升序排列，
取"真实题型"（排除一次性恶搞投稿）中的前 10 名，并逐一核对规则文本。
Dotchi Dotchi Loop 在 10 名内且已有 cspuz 求解器，一并纳入文档。
