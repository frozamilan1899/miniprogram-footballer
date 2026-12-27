# Footballer 小程序 · AI 协作规则

## 项目定位
微信原生小程序（足球活动/约球组织）：发布活动、报名/请假、附近球场、订阅消息通知、分享。
仓库：https://github.com/frozamilan1899/miniprogram-footballer.git

## 技术栈与目录
- 原生小程序（无 Taro / uni-app），云开发 + 云数据库
- `miniprogram/`：主程序；`pages/` 6 个页面 + `match`（未注册）；`common-js/util.js`；`common-style/`；`images/`
- `cloudfunctions/`：5 个云函数 `login`、`send_template_cancel`、`send_template_update`、`update_activity`、`update_auth`
- UI 组件：Vant Weapp 1.3.0，已构建在 `miniprogram/miniprogram_npm/@vant/weapp/`，页面直接按相对路径 `import`，**不要**随意删除或重建该目录
- 根目录 `package.json` 仅用于依赖声明；根 `node_modules` 已移出项目并加入 `.gitignore`，不要恢复

## 不可随意改动的关键配置
- `miniprogram/common-js/cloudConfig.js`：新云环境 ID `footballer-dev-d4ggyq0ypd9125b86`（微信体验版 6 个月，后续升个人版）；**不要在业务代码里硬编码环境 ID**。`app.js` 已恢复 `wx.cloud.init`，本地 openid 兜底保留，云端 openid 与数据库接管尚未开始
- `project.config.json`：AppID `wx0d46f913bb3935e6`，`libVersion` 3.7.8，本地有未提交改动（适配新版开发者工具）
- 订阅消息模板 ID 硬编码在两个 `send_template_*` 云函数内，改动前必须确认模板是否仍有效
- 数据库集合：旧环境 `footballer-tiny-nakea` 已过期，新环境集合尚未创建；原设计为 `activities`、`avatars`、`authorizations`、`notes`、`locations`，关键字段 `signUpList`、`askForLeaveList`、`referredOpenIds`、`updateTime`、`expectedCount`
- 当前活动数据仍在本地存储 `footballer_local_activities`；个人设置（头像、名称备注、常用位置）已本地化，跨用户协同需迁到新云环境

## 已知技术债（改造时优先考虑）
1. 22 处前端直接 `db.collection()` 读写，权限与校验依赖数据库权限，建议收敛到云函数
2. 云函数大量 `catch` 后只 `console.log`/`console.error` 并吞掉异常，调用方无法感知失败
3. 云环境、模板 ID、默认头像 URL 硬编码，建议抽到配置文件
4. `editActivity.js` 约 1186 行，单文件过大，建议拆分为业务 service + 页面逻辑
5. 无自动化测试、无 TypeScript、无 CI；`console.log` 约 89 处
6. Vant Weapp 1.3.0 与基础库 3.7.8 较旧，需验证兼容性

## 协作约定
- 默认**增量改造**，不要推倒重写；任何大改先给方案和影响范围，经确认后再动手
- 每次修改前先说明要改哪些文件；修改后列出改动并指出需要在微信开发者工具里验证的点
- 涉及云数据库/云函数/订阅消息的真机能力，模拟器预览无法覆盖，必须提示在微信开发者工具或真机验证
- 尊重现有页面路径与 tabBar 结构，避免破坏已发布用户的分享链接
- 当前阶段：已完成本地单机版全部页面与 UI 精修（`dev-codebuddy @ 7e578f8`，版本基线 2.0.1.0），开始分阶段接入新云开发环境；先接通环境不迁数据，再恢复云函数/集合权限，最后迁移活动与在线报名
- 产品定位：面向各种足球群管理者的通用约球与「足迹」记录工具；计划接入赞赏组件与流量主广告（Banner + 足迹海报激励视频）
- 已确认的本地单机版设计决策：
  - 报名/请假：保留入口与 `signUpList`/`askForLeaveList` 字段，语义改为「本地参与名单 / 请假名单」，手写姓名、不挂 openid，为未来接云保留字段兼容
  - 「附近」tab：保留三 tab 结构，改为「筛选我的本地活动」（按日期 + 常用位置或当前定位算距离），并补空态说明
  - 删除：只保留「删除本地活动」，二次确认后从 `footballer_local_activities` 移除，移除「删除他人活动/仅删自己报名」分支
  - tabBar 与页面文件暂不调整，空壳文件（`match`、`calDate.wxs` 等）清理留到最后阶段
- 回复使用简体中文
