# 日课一诗

一个基于原生微信小程序 + 云开发的诗词答题闯关小程序。

本仓库只开源代码，不包含题库数据。运行所需的题库（1129 条诗词题目及译文、赏析、作者介绍）需要关注公众号领取后，导入自己的云开发数据库。

## 体验小程序

<p align="center">
  <img src="assets/mini-program-qr.png" width="460" alt="扫码或微信搜一搜「日课一诗」">
</p>

## 名字的由来


- **苏轼**《答陈传道》：「知**日课一诗**，甚善，此技虽高才，非甚习，不能工也。」——夸奖友人每天坚持作诗，这四个字最早见于此处。
- **陆游**记家中的六叔祖陆傅：「平生喜作诗，**日课一首，有故则追补之**，至老不衰。」有事耽误了，回头补上即可，不必因此断了。
- 更早的**白居易**《与元九书》里也说：「昼课赋，夜课书，**间又课诗**。」

「日课」是每天的功课，不是喊口号；「一诗」是一天一诗，1129 关，慢慢闯。名字里最想留下的是陆游那句「有故则追补之」——不逼你天天来打卡，今天没空，明天补上就好。

## 效果图

<p align="center">
  <img src="screenshots/home.jpg" width="200" alt="首页">
  <img src="screenshots/quiz.jpg" width="200" alt="答题闯关">
  <img src="screenshots/quiz-result.jpg" width="200" alt="答题结果与学习弹窗">
</p>
<p align="center">
  <img src="screenshots/poster.jpg" width="200" alt="每日一诗海报">
  <img src="screenshots/battle.jpg" width="200" alt="好友对战">
</p>

## 题库领取

<p align="center">
  <img src="assets/wechat-search.png" width="460" alt="扫码或微信搜一搜「数星河Tech」">
</p>

1. 关注微信公众号「数星河Tech」
2. 在公众号对话框回复「题库」
3. 按自动回复的提示下载 `shici_info.zip`，解压得到 `shici_info.json`（包内另附 `领取说明.txt` 和 `示例数据/`）

`shici_info.json` 是微信云数据库可直接导入的 JSON Lines 格式（每行一个 JSON 对象，共 1129 条），对应数据库集合 `shici_info`。

## 功能

- 闯关答题：共 1129 关，每次进入从题库随机抽题，答对获得金币并推进关卡
- 求助与跳过：可消耗金币求助，或观看激励视频跳过当前题目
- 学习弹窗：答对/答错后展示原诗、译文及注解、鉴赏、作者介绍
- 每日一诗：按日期展示每日诗句，可生成带小程序码的分享海报
- 排行榜：按闯关进度与金币排名
- 好友对战：创建或加入房间，60 秒 40 题实时对战

## 目录结构

```
app.js / app.json / app.wxss   小程序入口与全局样式
pages/index/                   首页、每日一诗、分享海报
pages/home/                    答题闯关
pages/rank/                    排行榜
pages/battle/                  好友对战
pages/login2/                  完善游客资料
pages/templates/               答题结果/学习弹窗模板
utils/                         云开发封装、题目构建、每日一诗、海报绘制等
cloudfunctions/                云函数：battle、getOpenidShared、getOpenid、cloudbase_auth
```

## 快速开始

### 1. 导入项目

用微信开发者工具导入本目录。`project.config.json` 中的 `appid` 为 `touristappid`，请替换成自己的小程序 AppID。

### 2. 配置云开发

在开发者工具中开通云开发并创建环境，复制环境 ID，修改 `utils/cloud.js`：

```js
var RESOURCE_APPID = "";
var RESOURCE_ENV = "你的云环境ID";
```

`RESOURCE_APPID` 留空时直接使用自己的云开发环境。如果使用云开发「环境共享」（另一个资源方小程序共享云环境），则填入资源方 AppID 和资源方环境 ID，并在资源方部署 `cloudbase_auth` 云函数、配置共享权限。

### 3. 创建数据库集合

在云开发控制台 -> 数据库中创建以下集合：

| 集合名 | 权限建议 | 用途 |
| --- | --- | --- |
| `shici_info` | 所有用户可读 | 题库，小程序端按 `level` 查询题目，请不要开放写权限 |
| `user_info` | 所有用户可读，仅创建者可读写 | 用户昵称、闯关进度、金币，排行榜需要读取所有用户 |
| `battle_rooms` | 仅管理端可读写 | 对战房间，读写都在云函数 `battle` 中完成（首次调用时也会尝试自动创建） |

### 4. 导入题库

1. 按上文「题库领取」获取压缩包，解压出 `shici_info.json`
2. 云开发控制台 -> 数据库 -> 选择 `shici_info` 集合 -> 导入
3. 选择 `shici_info.json`，冲突处理模式首次选 `Insert`，更新已有题库选 `Upsert`

导入成功后应能看到 1129 条记录，`level` 为 1 到 1129。集合中每条记录的结构：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `_id` | string | 文档 ID |
| `level` | number | 关卡序号（1-1129） |
| `shicilist` | array | 题目数据，包含题干、选项、答案、原诗信息等 |
| `wordlist` | array | 字词相关数据（部分题目为空数组） |
| `translateList` | array | 译文及注释段落 |
| `appreciationlist` | array | 鉴赏段落 |
| `authorList` | array | 作者介绍段落 |

`shicilist[0]` 中主要字段：

| 字段 | 说明 |
| --- | --- |
| `content` | 题干 |
| `selecttext` | 选项，用 `#` 分隔 |
| `resulttext` | 正确答案 |
| `topictype` / `itemtype` | 题型标识与名称 |
| `shiciName` / `shiciAuthor` / `chaodai` | 诗名、作者、朝代 |
| `shiciContent` | 原诗内容 |

如果使用自己的题库，请保证 `level` 连续且唯一，并按题目数量修改 `cloudfunctions/battle/index.js` 中的 `MAX_LEVEL`。

### 5. 其他集合的字段结构

`user_info` 和 `battle_rooms` 不需要导入数据：前者在用户首次登录时由小程序自动写入，后者由云函数 `battle` 在首次对战时自动创建并写入。`shici_info.zip` 里的 `示例数据/` 目录放了这两张表各一条示例记录（已脱敏，仅用于看结构，导入后可在云开发控制台直接看到；不需要时删掉即可）。

**user_info**（一条记录 = 一个用户）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `_openid` | string | 用户 openid，小程序写入时系统自动带上，云函数按它定位用户 |
| `nickName` | string | 昵称 |
| `pass` | number | 已通过的关卡数，闯关榜按它降序（同关再比 `credit`） |
| `credit` | number | 金币数 |
| `isGuest` | boolean | 是否游客，正常登录后为 `false` |
| `battleWins` / `battleLosses` / `battleDraws` | number | 对战胜 / 负 / 平场次 |
| `battleTotal` | number | 对战总场次 |
| `battleStreak` | number | 当前连胜 |
| `battleBestStreak` | number | 最高连胜 |
| `battleUpdatedAt` | number | 最近一次对战结算的时间戳（毫秒） |

早期版本还写入过 `avatarUrl`、`stars`、`createTime`、`updateTime`，当前代码已不再使用，可忽略。

**battle_rooms**（一条记录 = 一个对战房间）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `roomCode` | string | 6 位房间号（字符集 `23456789ABCDEFGHJKLMNPQRSTUVWXYZ`） |
| `status` | string | `waiting` 等待加入 / `playing` 对战中 / `finished` 已结束 |
| `durationSec` | number | 单局时长（秒），默认 60 |
| `creatorOpenid` / `guestOpenid` | string | 房主 / 挑战者 openid，等待时 `guestOpenid` 为 `""` |
| `creator` / `guest` | object | `{ nickName, initial }`，昵称与首字；等待时 `guest` 为 `null` |
| `questions` | array | 本局题目，最多 40 道，每项 `{ qid, item, wordlist, answer }`；`item` 为题库 `shicilist[0]` 的精简字段（`resulttext` / `selecttext` / `topictype` / `itemtype` / `content` / `imagename` / `shiciContent` / `shiciName` / `shiciAuthor` / `chaodai`） |
| `creatorResult` / `guestResult` | object | `{ correct, elapsedMs, submittedAt }`，未交卷为 `null`；先比 `correct` 多者胜，相同比 `elapsedMs` 小者胜 |
| `winner` | string | `creator` / `guest` / `draw`，未结束为 `""` |
| `createdAt` / `startedAt` / `finishedAt` | number | 创建 / 开局 / 结束的毫秒时间戳，未发生为 0 |

### 6. 部署云函数

在开发者工具中展开 `cloudfunctions/`，对以下目录逐个右键 ->「上传并部署：云端安装依赖」：

- `battle`：好友对战
- `getOpenidShared`：获取用户 openid
- `getOpenid`：获取 openid 的普通版本（可选）
- `cloudbase_auth`：环境共享鉴权（仅使用环境共享时需要）

### 7. 编译运行

完成以上配置后编译即可在模拟器或真机预览。涉及登录、云函数调用与广告的功能建议在真机上测试。

## 上线前需要替换的内容

- 激励视频广告位：`pages/home/home.js` 中的 `SKIP_REWARDED_AD_UNIT_ID`，替换成自己的激励视频广告位 ID。开发者工具模拟器无法展示真实广告，请用真机测试。
- 分享海报小程序码：`assets/mini-code.png` 和 `utils/miniCodeData.js`（base64 data URL 版本）是示例海报使用的小程序码，请替换成自己的小程序码。
- 每日一诗内容：`utils/dailyPoems.js` 内置了 169 条每日一诗展示文本，可按需修改。

## 开源协议

代码基于 [MIT License](./LICENSE) 开源。题库内容不在本仓库中，仅供学习交流使用。
