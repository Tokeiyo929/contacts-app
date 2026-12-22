# contacts-app

家庭联系人微信小程序。Cloudflare Worker 在 `contacts.tuqingyu.xyz` 提供 API，数据保存在 Neon PostgreSQL。小程序只读，支持登录、搜索、查看详情、复制号码、拨号和浏览家谱。

## 使用

- 用访问密码登录。小程序在本机记住密码，点首页「锁定」会清除密码和列表缓存。接口返回 401 时会回到登录页。
- 按姓名或手机号搜索。匹配忽略大小写、空格、括号与连字符。列表按添加时间升序排列，缺少时间的联系人放在末尾，同一时间按姓名排序。
- 列表、详情和家谱在内存中复用最近一分钟的列表。下拉刷新立即请求新数据。刷新失败时可以继续查看原列表或点「重试」。
- 家谱支持单指拖动、双指缩放、加减按钮和「全览」。图缩得很小时，点节点先放大，再点姓名进入详情。

## 项目结构

| 位置 | 职责 |
| --- | --- |
| `src/worker.js` | HTTP 路由、鉴权、输入校验和错误响应 |
| `src/contacts.js` | 参数化 SQL、联系人范围校验、跨表原子写入 |
| `miniprogram/utils/` | 请求、会话、联系人缓存、搜索索引、格式化和导航 |
| `miniprogram/pages/index/`、`detail/` | 登录、列表与只读详情 |
| `miniprogram/pages/tree/` | 页面生命周期、关系布局、视口手势和 Canvas 渲染 |
| `test/` | Node 测试，使用模拟的微信 API 和内存 PostgreSQL |
| `ci/upload-miniprogram.mjs` | 本地编译检查和小程序开发版上传 |

历史微信单表导入、拆分、合并和批量删除脚本已移除。旧脚本与当前表结构不兼容，历史版本可在 Git 中查看。个人备份、数据库连接串、访问密码和上传密钥不要提交到仓库。

## 本地验证

建议使用 Node.js 24。运行以下命令不需要线上数据库或上传密钥。

```bash
npm ci
npm test
npx wrangler deploy --dry-run
```

`npm test` 在 PGlite 内创建测试表，执行 Worker 的实际 SQL，覆盖首个编号 0、跨表回滚和非联系人记录保护。页面测试模拟请求、触摸和微信导航，不能替代真机验证。

微信编译检查与上传共用 `miniprogram-ci`。脚本优先加载本地安装，也支持全局安装。离线检查使用编译器的默认项目属性。

```bash
npm install -g miniprogram-ci@2.1.31
npm run check:mp
```

微信开发者工具打开 `miniprogram/`。真机回归时检查密码错误后重试、搜索后进入详情再返回、断网下拉刷新、家谱缩放后继续拖动、点节点打开详情、锁定后重新登录。正式预览前，在小程序后台配置 request 合法域名 `https://contacts.tuqingyu.xyz` 及所需的头像下载域名。

## 数据与 API

本地运行 `npm run dev` 前，在已忽略的 `.dev.vars` 中配置测试库的 `DATABASE_URL` 和 `CONTACTS_PIN`。小程序请求地址由 `miniprogram/utils/api.js` 中的 `BASE` 指定，默认指向线上域名。

- `people` 保存 `id, name, phone, province, city, description, avatar_url, notes, added_at`。新增使用现有的 `contacts_seq` 序列。
- `contacts.id` 关联 `people.id`，`contacts.tags` 为 JSONB。家谱使用对象形式，例如 `{"zid":10,"gen":2,"pa":[3],"sp":[11]}`。其中 `zid` 是族记编号，`pa` 和 `sp` 分别是父母和配偶的族记编号。打开详情使用联系人编号。
- 登录以外的接口需要请求头 `X-Pin`。写入时 `tags` 是完整替换，旧式标签数组不包含家谱关系。更新家谱成员时要保留关系字段。

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| POST | `/api/login` | 校验 `{"pin":"…"}` |
| GET | `/api/contacts` | 返回 `{ contacts }` |
| GET | `/api/contacts/:id` | 返回 `{ contact }` |
| POST | `/api/contacts` | 新增，支持 name、phone、description、tags |
| PATCH | `/api/contacts/:id` | 更新 name、phone、notes、tags |
| DELETE | `/api/contacts/:id` | 删除联系人及其对应的 people 记录 |

## 发布

- Worker 使用 `npx wrangler secret put DATABASE_URL` 与 `npx wrangler secret put CONTACTS_PIN` 设置密钥，再运行 `npm run deploy`。
- 小程序开发版使用 `npm run upload:mp`。密钥路径为 `ci/profiles/private.wxd40973d90aa34b31.key`。当前 AppID 与「穿搭打分」共用，上传会覆盖该 AppID 的开发版。

## 开源实现对照

| 对照源码 | 在本项目中的应用 |
| --- | --- |
| [Nextcloud Contacts](https://github.com/nextcloud/contacts/blob/5c54cbea0ccf4a68b14df49fdc919dba82e490cf/src/store/contacts.js#L287-L296) | 数据变化时生成有序列表，搜索沿用排序结果 |
| [TDesign 搜索](https://github.com/Tencent/tdesign-miniprogram/blob/5bd8700489f4815d19543cc469100fdb83bff594/packages/components/search/search.ts#L85-L89) 与 [下拉刷新](https://github.com/Tencent/tdesign-miniprogram/blob/5bd8700489f4815d19543cc469100fdb83bff594/packages/components/pull-down-refresh/pull-down-refresh.ts#L220-L255) | 清空与输入使用同一个筛选流程，刷新状态跟随请求 |
| [TanStack Query](https://github.com/TanStack/query/blob/40991b1632e48d50b43c0016fdf4253bd78bc62e/packages/query-core/src/query.ts#L695-L729) | 缓存时效与并发请求复用 |
| [family-chart](https://github.com/donatso/family-chart/blob/c7d22492dfc3090109cf28c6d4c82b1ee4ffd770/src/store/format-data.ts#L14-L29) | 在布局前统一关系数据 |
| [D3 Zoom](https://github.com/d3/d3-zoom/blob/6072b76679f94f3ca009b0001f56a9f71add1b4d/src/zoom.js#L348-L385) | 双指焦点变换和手指离开后的拖动衔接 |
| [Neon Serverless](https://github.com/neondatabase/serverless/blob/f5efb67c5ddbb3ff7425d0d0b77cfdec4fc00d19/README.md#L96-L119) | 按 HTTP 请求的事务边界设计写入，使用 PostgreSQL 数据修改 CTE 合并两表操作 |
