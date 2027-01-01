# 家庭联系人

原生 SwiftUI 客户端，支持 iOS 17 及以上的 iPhone 和 iPad。Cloudflare Worker 在 `contacts.tuqingyu.xyz` 提供 API，数据保存在 Neon PostgreSQL。可查看联系人并编辑亲属关系，无需系统通讯录权限。

## 安装与使用

从 [最新 Release](https://github.com/Tokeiyo929/contacts-app/releases/latest) 下载 `contacts-unsigned.ipa`，用 Sideloadly 等工具签名安装。也可以用 Xcode 16 或更高版本打开 [FamilyContacts.xcodeproj](ios/FamilyContacts.xcodeproj)，选择 FamilyContacts 和 iPhone 模拟器运行。真机调试时在 Signing & Capabilities 选择自己的开发团队。

- 首次使用或从密码版升级时，用知序（ai-girlfriend）已配置的机主手机号登录。输入中国大陆手机号，获取 6 位短信验证码，5 分钟内完成验证。每次发送至少间隔 60 秒，24 小时内最多 5 次。
- 钥匙串只保存本机的会话令牌。会话有效期为 180 天，重新登录会替换上一次的家庭联系人会话，不影响知序或朋友。打开应用时自动恢复会话。联系人接口返回 401 时清除本机会话和内存缓存，返回登录页重新验证。
- 按姓名或手机号搜索，忽略大小写、空格、括号与连字符。列表、搜索结果和亲属选择页都按亲属关系由近到远排列，距离取亲子、配偶关系经过的最少步数。同距离时兄弟姐妹优先，再按出生年和联系人编号排列。未连通的联系人排在末尾。编辑关系保存后自动重排。点按联系人可查看资料、复制号码和拨号。
- 详情页以当前联系人为中心，上方显示父母，下方显示子女，另列配偶和兄弟姐妹。点按带箭头的亲属可查看对方资料。性别、出生年份和已故标记在关系图中展示，字和备注单独显示。缺少性别时用中性称谓。布局参考了 [Gramps Web 的上下代视图](https://github.com/gramps-project/gramps-web/blob/main/src/charts/TreeChart.js) 和 [webtrees 的家庭分组](https://github.com/fisharebest/webtrees/tree/main/resources/views/modules/relatives)。
- 在详情右上角点「编辑关系」，按姓名或手机号搜索并选择父母、配偶、子女。点红色减号可解除关系，保留联系人。选错类别时先移除，再添加到正确分组。点「保存」核对变更并确认，双方详情会一起更新。兄弟姐妹按共同父母推算，可以从编辑页进入对方的关系页修改父母。
- 列表和详情共享一分钟的内存缓存。下拉立即刷新。刷新失败时可继续查看已有资料或点「重试」。保存遇到网络错误时保留当前草稿，遇到关系冲突时可放弃修改并刷新。

## 测试和发布

推送到 main 的 iOS、tests 或构建工作流改动会触发 [iOS IPA](.github/workflows/build-ios.yml)，也可在 Actions 手动运行。CI 用 swiftc 测试搜索、亲属距离排序和亲属关系，构建设备 Release 和模拟器 Debug，再执行应用内回归和截图巡访。全部通过后，main 发布对应提交的 `ipa-编号` Release，历史版本保留。其他分支手动运行仅生成构建产物。

Debug 支持启动参数 `-autoTest` 和 `-autoSmoke`。测试通过 URLProtocol 和内存会话存储隔离网络及钥匙串。安装 Debug 包后在 macOS 运行以下命令，截图巡访需要脚本与应用握手。

```bash
bash tests/simulator.sh booted autoTest
bash tests/simulator.sh booted autoSmoke
```

在 Actions 的 smoke-screenshots 产物中查看截图与日志。真机回归时检查验证码自动填充、重发倒计时、会话恢复和失效后重新验证、断网刷新、拨号、剪贴板以及亲属详情的连续跳转和返回。

## Worker 开发

建议使用 Node.js 24。测试模拟短信认证绑定，使用 PGlite 在内存中验证 SQL，覆盖会话校验、旧密码拒绝、首个编号 0、跨表回滚和非联系人记录保护。不会发送短信或连接生产数据库。

```bash
npm ci
npm test
npx wrangler deploy --dry-run
```

运行 `npm run dev` 前在已忽略的 `.dev.vars` 中配置测试库的 `DATABASE_URL`。本地联调还需在本机运行提供 `OwnerLogin` 的 `aigf-bridge` Worker。用 [ContactsAPI.swift](ios/FamilyContacts/ContactsAPI.swift) 中的 base 指定客户端地址。

部署前确认同一 Cloudflare 账号下的 `aigf-bridge` 已启用机主短信认证并导出 `OwnerLogin`。跨 Worker 绑定 `OWNER_LOGIN` 使用独立实例 `contacts-app:owner:v1` 保存限额、验证码状态和会话摘要。变更机主时同步更换实例名，使旧会话失效。绑定不可用时受保护的请求会失败。机主号码与短信密钥由知序管理，请勿写入本项目或 IPA。

首次部署使用 `npx wrangler secret put DATABASE_URL` 设置数据库连接串。用 `npm run deploy` 发布 Worker，配套更新 iOS 客户端。旧客户端无法再用访问密码登录，旧密钥 `CONTACTS_PIN` 不再使用。发布 IPA 不会自动部署 Worker。

## 数据与 API

- 升级旧库时，在部署新版 Worker 前执行 [001_contact_profile.sql](migrations/001_contact_profile.sql)。迁移会在一个事务内建列并一次性导入旧族记记录，将普通文字保留在备注中，保留原描述及亲属编号。列已齐全时再次运行会跳过，不会覆盖修改或清空的字段。
- 再执行 [002_contact_self.sql](migrations/002_contact_self.sql)，在私有数据库中将机主所在的 `contacts` 行标记为 `is_self = true`。该标记只用于排序，不参与登录鉴权。数据库限制最多一条，客户端不能修改。没有标记时按联系人编号排列。
- 执行 [003_shared_person_profile.sql](migrations/003_shared_person_profile.sql)，与朋友 App 共用同一份迁移。首次建列时导入已有号码和出生年份。以后由 `people.birthday` 统一记录生日，亲属排序从中读取年份。只知道月日时不推断出生年份。
- 在详情点“生日”或“编辑号码”可修改资料。PATCH 接受公历 `YYYY`、`MM-DD` 或 `YYYY-MM-DD`，空字符串清空生日。号码统一为 `phones` 字符串数组，提交空数组可清空。省略字段时保留原值。搜索支持任意一条号码。
- `people` 保存 `id, name, phones, birthday, province, city, description, avatar_url, notes` 等共用资料。相同编号在朋友 App 和家庭联系人中使用同一份资料。添加时间仅供朋友应用使用。新增使用现有的 `contacts_seq` 序列。
- `contacts.id` 关联 `people.id`，`contacts.tags` 为 JSONB。亲属关系使用对象形式，例如 `{"zid":10,"gen":2,"pa":[3],"sp":[11]}`。其中 `zid` 是族记编号，`pa` 和 `sp` 分别是父母和配偶的族记编号。打开详情使用联系人编号。
- 联系人接口和旧版会话撤销接口需要请求头 `Authorization: Bearer <token>`。PATCH 写入 `tags` 会完整替换标签。编辑亲属请使用下方的 PUT 接口。
- 关系编辑传编辑前后的完整关系，使用联系人编号。例如 `{"previous":{"parents":[2],"spouses":[],"children":[]},"current":{"parents":[3],"spouses":[],"children":[]}}`。服务端核对旧关系，检查重复、自引用及亲子循环，原子更新相关成员的 `pa` 和 `sp`，返回更新后的 `{ contacts }`。关系发生冲突时返回 409，重复提交已生效的修改会返回成功。

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| POST | `/auth/send` | 用 JSON 提交 `{"phone":"+86…"}`，限流时返回 429 和 `retryAfter` 秒数 |
| POST | `/auth/verify` | 提交 `phone` 和 6 位字符串 `code`，成功返回 `{ ok, token }` |
| POST | `/auth/logout` | 撤销当前会话 |
| GET | `/api/contacts` | 返回 `{ contacts }` |
| GET | `/api/contacts/:id` | 返回 `{ contact }` |
| PUT | `/api/contacts/:id/relationships` | 修改父母、配偶和子女关系 |
| POST | `/api/contacts` | 新增，支持 name、phones、birthday、city、notes、tags、gender、is_deceased、courtesy_name 和 description |
| PATCH | `/api/contacts/:id` | 更新 name、phones、birthday、city、notes、tags、gender、is_deceased、courtesy_name |
| DELETE | `/api/contacts/:id` | 删除家庭联系人，仍在 friends 中的人员保留共享资料 |
