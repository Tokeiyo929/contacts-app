# contacts-app

个人联系人管理应用（微信好友导入版）。

- **后端**: Cloudflare Worker（网页 + API 一体）
- **数据库**: Neon Postgres（`contacts` 表）
- **数据来源**: 微信 4.x PC 端 `contact.db` 解密导出（75 位好友），配套导出脚本在 `D:\wechat-export\scripts\`

## 功能

- 好友列表（备注/昵称/微信号/手机号搜索，拼音排序，星标置顶）
- 详情页：头像、微信号/wxid 复制、地区、签名、描述
- 手机号支持一键拨打 / 发短信（iPhone 上直接用）
- 可编辑：备注、标签、笔记（存 Neon，不影响微信数据）
- PIN 访问保护（`X-Pin` 请求头，页面内输入一次记住）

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
npx wrangler deploy
```

密钥管理（已设置，勿提交到仓库）：

```bash
printf "<连接串>" | npx wrangler secret put DATABASE_URL
printf "<新PIN>"   | npx wrangler secret put CONTACTS_PIN
```

## 注意

- 仓库不含任何联系人数据、数据库连接串与 PIN（见 `.gitignore`）。
- 微信数据仅限个人备份用途，勿分享导出文件与密钥。
