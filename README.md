> **宸插苟鍏?[devkit](https://github.com/JAKE1266/devkit)锛岃浣跨敤 `devkit log`** 鈥?鏈粨搴撲繚鐣欎负鍘嗗彶鍙傝€冦€俙n
# log-sift

[![CI](https://github.com/JAKE1266/log-sift/actions/workflows/ci.yml/badge.svg)](https://github.com/JAKE1266/log-sift/actions/workflows/ci.yml)

> 源码：<https://github.com/JAKE1266/log-sift> · 安装：`npm i github:JAKE1266/log-sift`（或直接克隆运行）

零依赖**日志过滤/高亮工具**:流式逐行读取大文件(内存恒定)、正则/级别/时间范围组合过滤、级别分布与高频词统计、tail 跟随。CLI 与本地 Web UI 双入口。纯 Node.js(≥18)。

> Web UI 只接受**粘贴的文本**,不提供任意文件路径读取——本地文件场景走 CLI。

## 快速开始

```bash
npm test                        # 51 项断言(mock 时钟/50k 行夹具,零真实等待)
node cli.js app.log --level >=WARN --stats
node server.js                  # → http://127.0.0.1:8799(粘贴分析)
```

## CLI

```
log-sift <file> [选项]
  --grep TEXT       子串过滤(大小写不敏感)
  --regex RE        正则过滤(与 --grep 二选一,无效正则中文报错)
  --level LEVELS    "INFO,WARN" 枚举,或 ">=WARN" 阈值(DEBUG<INFO<WARN<ERROR<FATAL)
  --from / --to     时间范围 YYYY-MM-DD[ HH:MM:SS](date-only = 整天)
  --invert          反选
  --tail            跟随文件增长(轮询,截断自动重读)
  --stats           级别分布 + 高频词 Top 10
  --max-lines N     输出上限(默认 1000,防内存)
  --numbers         输出带行号
  --json            JSON 输出
```

退出码:有匹配 0,无匹配 1。

## 级别识别(宽松,按优先级)

1. 方括号标签 `[ERROR]`
2. `level=warn` / `level="error"`
3. 行首单词 `ERROR …`
4. 兜底:行内出现 FATAL/ERROR/WARN/WARNING/DEBUG/TRACE/INFO
别名折叠:ERR/SEVERE/CRITICAL→ERROR,WARNING→WARN;都不匹配 → `unknown`。

## 时间戳识别

ISO(`2026-11-21T08:00:00.123Z` / `+08:00`)、空格分隔(`2026-11-21 08:00:00[.123]`)、斜杠(`2026/11/21 08:00:00`)、Apache 方括号(`[21/Nov/2026:16:00:00 +0800]`,含时区折算)。纯时间行无日期 → null。

## 库 API

```js
import { readLines, watchLines } from './lib/reader.js'     // 流式逐行 / tail 跟随
import { compileFilters } from './lib/filters.js'           // AND 组合过滤器
import { sift } from './lib/sift.js'                        // 一站式管线(含统计)
import { levelStats, topKeywords } from './lib/sift.js'

const f = compileFilters({ level: '>=WARN', grep: 'db', regex: false })
const r = await sift('app.log', f, { maxLines: 1000 })
r.matched   // [{ line, lineNo, level, ts }]
r.keywords  // 高频词 [[word, count], …]
```

## 设计

- **流式 by construction**:`node:readline` 逐行消费,从不整读文件;消费者返回 `false` 可提前终止(计数只反映已读部分)
- **tail 跟随**:字节偏移轮询增量,自动处理文件截断(size < position → 重读);`maxLines` 全局封顶
- **date-only 陷阱**:V8 的 `Date.parse('2026-11-21Z')` 宽容返回午夜而非 NaN——时间过滤显式先判 `YYYY-MM-DD` 再补全天量(踩坑史)
- **Web UI 只收粘贴文本**:杜绝把任意客户端路径暴露成文件读取接口

## 文件结构

```
log-sift/
├── cli.js             # CLI(过滤参数/统计/tail/退出码)
├── server.js          # POST /api/sift(粘贴文本)+ 单文件仪表盘
├── public/index.html  # 粘贴分析视图(过滤表单/级别徽章/命中高亮/高频词)
├── lib/
│   ├── reader.js      # readLines(流式/提前终止)+ watchLines(tail)
│   ├── parse.js       # 级别识别(4 策略)+ 时间戳提取(4 格式)
│   ├── filters.js     # AND 组合过滤器(子串/正则/级别枚举与阈值/时间窗/反选)
│   └── sift.js        # 管线(过滤 + 匹配封顶 + 统计)
└── test/              # reader(7) + parse(8) + filters(13) + stats(5) + E2E(11) + 语法(7) = 51 项
```

## License

MIT
