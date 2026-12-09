# ImageDecodeDesk

图像解码竞争与首屏展示实验台。把同一组自绘地貌 PNG 放进不同版位，观察浏览器为 CSS 展示宽和 DPR 选中了哪个宽度。画板只消费本轮成功解码的实际候选。首屏必需位全部提交后，才能把这些画布的像素拼成 PNG 留样。

## Windows 本机

需要 Node.js 22 或更新版本、npm 和本机 Chrome 或 Edge Chromium。Node 内置 HTTP、压缩和测试组件承担运行，无 npm 第三方依赖。依赖图由 package-lock.json 锁定。

```powershell
npm ci --offline --no-audit --no-fund
npm run build
npm start
```

在浏览器打开 [127.0.0.1:4179](http://127.0.0.1:4179/)。可用 `npm start -- --port 4182` 换端口。`npm run build` 在本仓生成三类地貌的四档图像和出货清单，并发布浏览器模块到 .build。样本完全由源码制图，网页和图像服务均在本机回环。

## 使用样本

- 选择「封面与副图」、潮汐河口、300 CSS px 和「本地直送」后开始。查看「原生候选与解码」的实际候选与固有 CSS 宽。DPR 加倍时重跑，可以观察候选资源和画布像素的变化。
- 把线路改为「河口仅余小片」。大档在回环服务中返回 404，仍可由 192w 河口片成功落图。切到「整架缺片」后，必需位保留缺片标记，留样禁用。
- 以「分段慢线」和 1 个并行位运行「双幅横带」，再以 3 个并行位重复。展开打样估算、交付时间轴和传输去向，查看排队、响应结束至解码及首屏帧边界。点击画板可读已提交的 RGBA 像素，点击「统计选中画布」可查看采样亮度。
- 解码容量按源像素所需的 RGBA 空间管住同时解码的占用：DPR 为 2 的 640 源像素档按 640 计，不按页面 CSS 宽。把容量降到 1 MiB 后，960w 正常档单张超额，必需位实际改取能放下的低档落图，首屏 PNG 仍在真实落图齐备后开放。展开「解码容量与阻塞」核对峰值估算和被额度阻塞的时段。

`decode()` 等待从赋源后计时，可覆盖网络收取。响应结束到解码完成是派生间隔。首屏帧边界取最后一个必需位提交后的第二次帧回调。RGBA 数值是按 4 字节每像素推算的工作量级，浏览器内存分配和实际合成呈现需使用专门工具另测。

## 验证

```powershell
npm run build
npm test
npm run test:browser
```

浏览器探针读取原生 Resource Timing、实际候选、画布像素、交付回执以及导出的 PNG。它从临时 Chrome 用户目录启动 headless Chromium，使用回环随机端口。可用 `$env:DESK_BROWSER = 'C:/path/to/chromium.exe'` 显式指定浏览器。需要保存凭据时运行 `npm run test:browser -- --evidence ../author/browser-evidence.json`。

服务入口为 origin/server.mjs，页面入口为 index.html 与 desk/main.mjs。回环提供 /api/catalog 和 /api/receipts?run=…。srcset 与重试由 plan 和 decode 负责，stage 控制已提交画板和留样，measure 汇合浏览器和服务端的成本记录。
