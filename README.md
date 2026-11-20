# contacts-app

个人联系人管理应用（微信好友导入版），有网页版与微信小程序两个前端。

- **后端**: Cloudflare Worker（网页 + API 一体），自定义域 `contacts.tuqingyu.xyz`
- **数据库**: Neon Postgres（`contacts` 表）
- **数据来源**: 微信 4.x PC 端 `contact.db` 解密导出（现 46 位好友），配套导出脚本在 `D:\wechat-export\scripts\`
- **前端**: 网页版（Worker 内联页面）+ 微信小程序（`miniprogram/`）

## 功能

- 好友列表（按认识时间从早到晚排序；支持备注/昵称/微信号/手机号搜索）
- 加好友时间：从微信 `contact.db` 的 `extra_buffer` 字段 41 提取，存 `contacts.added_at`
- 详情页：头像、微信号复制、地区（转中文显示，不显示国家）、加好友时间、描述
- 手机号一键拨打（小程序内也可复制号码；短信需系统剪贴板粘贴）
- 详情页只读：备注/标签/笔记编辑、星标、删除按钮均已移除
- PIN 访问保护（`X-Pin` 请求头，页面内输入一次后本地记住）

## 微信小程序

- 目录：`miniprogram/`（原生框架，无构建步骤），页面：`pages/index`（登录 + 列表）、`pages/detail`（详情/删除）
- 接口基地址：`miniprogram/utils/api.js` 中的 `https://contacts.tuqingyu.xyz`
- appid 与「穿搭打分」小程序共用：`wxd40973d90aa34b31`（上传会覆盖该 appid 的开发版，已发布版本不受影响）
- 开发：微信开发者工具打开 `miniprogram/`，详情 → 本地设置 → 勾选「不校验合法域名」
- **正式预览/体验版前**，需在 mp.weixin.qq.com → 开发管理 → 服务器域名 → request 合法域名中加入 `https://contacts.tuqingyu.xyz`；头像图片域名加入 downloadFile 合法域名（若图片走微信 CDN 一般无需）

上传开发版（miniprogram-ci，密钥复用 outfit-scorer，已 gitignore）：

```bash
npm run upload:mp
# 或
node ci/upload-miniprogram.mjs --private-key-path ci/profiles/private.wxd40973d90aa34b31.key --version 1.0.0 --desc "联系人"
```

## API

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/login` | `{pin}` 登录 |
| GET | `/api/contacts` | 全量列表 |
| POST | `/api/contacts` | 新增/按 wxid 合并 |
| GET | `/api/contacts/:id` | 详情 |
| PATCH | `/api/contacts/:id` | 更新 remark/notes/tags/starred/phone |

所有 `/api/*` 需带 `X-Pin` 头。

## 本地开发

```bash
npm install
npm run test          # 本地直连 Neon 跑 11 项逻辑测试
npx wrangler dev      # 本地起服务（需要 .dev.vars 提供 DATABASE_URL / CONTACTS_PIN）
```

## 部署

```bash
npx wrangler deploy   # 同时发布 workers.dev 与 contacts.tuqingyu.xyz（自定义域，国内可直连）
```

密钥管理（已设置，勿提交到仓库）：

```bash
printf "<连接串>" | npx wrangler secret put DATABASE_URL
printf "<新PIN>"   | npx wrangler secret put CONTACTS_PIN
```

## 注意

- 仓库不含任何联系人数据、数据库连接串、PIN 与上传密钥（见 `.gitignore`）。
- 微信数据仅限个人备份用途，勿分享导出文件与密钥。
- 小程序上传密钥：`ci/profiles/private.wxd40973d90aa34b31.key`（来自 outfit-scorer，不入库）。
