# 贡献指南

感谢参与《裂隙守望 · Rift Warden》。这是一个零外部素材、完全程序化生成的
开源 Web 游戏，下面是协作约定。

## 开发环境

- Node.js 18+，推荐使用项目锁定的依赖版本
- 若全局 npm 源不可用，安装时显式指定公共源：
  `npm install --registry=https://registry.npmjs.org/`
- 字体子集化需要 Python 3 + `fonttools` + `brotli`：
  `pip install fonttools brotli`

## 常用命令

```bash
npm run dev          # 启动开发服务器 http://localhost:5173
npm run build        # 类型检查 + 生产构建（提交前必须通过）
npm test             # 无头冒烟回归：visual / menu / boss
npm run test:perf    # 压力性能（FPS / 内存 / longtask）
npm run test:profile # 子系统耗时剖析
```

## 代码约定

- **TypeScript 严格模式**，`npm run build` 必须零错误、零未使用变量告警。
- **数据与表现分离**：玩法数值放在 `src/game/data/` 与 `config.ts`，
  调平衡不改逻辑；实体类不持有战斗系数。
- **零外网依赖**：不要引入运行时网络请求或外部素材。新增美术优先走
  `src/game/art/` 的程序化管线；新增字体必须自托管并更新子集。
- **性能优先**：高频对象（投射物、掉落物、飘字）走对象池，禁止在
  `update` 热路径里分配数组/闭包；敌人阴影血条用共享 Graphics 批量绘制。
- 测试钩子只能挂在 `import.meta.env.DEV` 下，禁止污染生产构建。

## 提交前检查清单

1. `npm run build` 通过；
2. `npm test` 三个冒烟测试全部零控制台错误；
3. 涉及战斗/刷怪/掉落改动时，补跑 `test:perf` 确认无 longtask、内存不增长；
4. 涉及美术改动时，运行 `node tests/art-check.mjs` 并人工查看截图；
5. 行为变化同步更新 README 与必要的注释。

## 提交信息

建议使用约定式提交：`feat:` 新功能、`fix:` 缺陷、`perf:` 性能、
`art:` 美术、`refactor:` 重构、`docs:` 文档、`test:` 测试、`chore:` 工程。

## 字体与素材授权

仓库内字体遵循 SIL OFL-1.1，代码遵循 MIT（见 [LICENSE](./LICENSE)）。
请勿提交未经授权的位图、音频或商标素材。
