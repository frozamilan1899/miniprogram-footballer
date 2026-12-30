# Footballer 小程序 · AI 协作规则

## 项目定位
微信原生小程序（足球活动/约球组织）：发布活动、报名/请假、附近球场、订阅消息通知、分享。
仓库：https://github.com/frozamilan1899/miniprogram-footballer.git

## 技术栈与目录
- 原生小程序（无 Taro / uni-app），云开发 + 云数据库
- `miniprogram/`：主程序；`pages/` 6 个页面 + `match`（未注册）；`common-js/util.js`；`common-style/`；`images/`
- `cloudfunctions/`：3 个现役云函数 `login`、`activities`、`userSettings`（旧通知相关 4 个已删除）
- UI 组件：Vant Weapp 1.3.0，已构建在 `miniprogram/miniprogram_npm/@vant/weapp/`，页面直接按相对路径 `import`，**不要**随意删除或重建该目录
- 根目录 `package.json` 仅用于依赖声明；根 `node_modules` 已移出项目并加入 `.gitignore`，不要恢复

## 不可随意改动的关键配置
- `miniprogram/common-js/cloudConfig.js`：云环境 ID `footballer-dev-d4ggyq0ypd9125b86`（微信体验版 6 个月，长期用个人版）与订阅消息模板 ID；**不要在业务代码里硬编码环境 ID 或模板 ID**
- `cloudfunctions/activities/config.js`：订阅模板 ID 与 `miniprogramState`（测试用 `trial`/`developer`，正式发布改回 `formal`），需与 `cloudConfig.js` 保持一致
- `project.config.json`：AppID `wx0d46f913bb3935e6`，`libVersion` 3.7.8
- 数据库集合（新环境）：`activities`（ADMINWRITE，读写全部走云函数；`list` / `nearby` 均按 20 条远端分页，云端按距离与时间筛选；本地缓存 `footballer_local_activities` 仅用于离线兜底与统计）、`footprints`（按真实 OPENID 隔离的个人足迹快照，与活动文档解耦，删除活动不影响他人足迹；清空全部数据只删自己的足迹）、`userSettings`（按真实 OPENID 隔离，存名称备注/常用位置/发布偏好；头像仍存本地）
- 订阅通知：`activities` 云函数在报名/请假/删除时按 `subscribedOpenIds` 下发，一次授权一条，只消费实际收到的人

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
- 当前阶段：2.0.2.6 体验版（2.0.2.5 审核被拒后先修产品内发现的问题，上线/申诉策略稍后讨论）；商业化（流量主/赞赏）留待后续版本
- 产品定位：面向各种足球群管理者的通用约球与「足迹」记录工具；足迹页只做统计与近期记录展示，不生成图片海报
- 已确认的本地单机版设计决策：
  - 报名/请假：保留入口与 `signUpList`/`askForLeaveList` 字段，语义改为「本地参与名单 / 请假名单」，手写姓名、不挂 openid，为未来接云保留字段兼容
  - 「附近」tab：保留三 tab 结构，展示他人创建的活动（排除自己发布的，过去 3 天内及未来），距离/时间在云端筛选并按 20 条远端分页，不写入共享缓存
  - 删除：只保留「删除本地活动」，二次确认后从 `footballer_local_activities` 移除，移除「删除他人活动/仅删自己报名」分支
  - tabBar 与页面文件暂不调整，空壳文件（`match`、`calDate.wxs` 等）清理留到最后阶段
- 输入与展示约定：活动主题用可换行文本框、最多 100 字；首页/附近/邀请页/足迹列表/分享标题统一展示前 20 字并以 … 截断；分享标题格式为「时间 · 地点｜主题」，不加「咱们球场见」前缀；名称备注超过 20 字提示拦截、不静默截断；个人设置云端读写串行排队，避免旧值覆盖新值；场地可选 `location.court`（球场细分，最多 20 字），只在常用位置维护（地图选点后展开表单补填，手动填写也可填），编辑页不再显示细分输入行；展示为「主场地 · 细分」，导航与分享标题带细分，足迹统计仍按 `location.name` 归并
- 附近页边界：「附近」卡片仅展示他人活动摘要，不提供点击进入详情或在线报名入口，避免社交互动带来的内容风险与隐私问题
- 已实现（2.0.2.5 / 2.0.2.6）：#11 常用场地细分「几号球场」（`location.court` 贯穿常用位置、编辑页、邀请页、首页/附近、分享载荷与 `activities`/`userSettings` 两个云函数的 cleanLocation）；#5 活动复制（首页左滑「复制」在「删除」左侧，卡片分割线下方左侧保留管理/查看/回顾入口、右下角「左滑复制｜删除」提示；复制带出主题/时长/人数/场地进入新建态，清空时间与名单，不自动带出上一场配置）；已移除足迹海报生成与相册保存功能
- 清空体验：清空全部数据改串行（先 `activities.clearMine` 删自己的活动与足迹，再 `userSettings.clear` 清配置并写下 `activitiesClearedAt`，最后 `syncToCache`）；`activities.list` 按 `updateTime < activitiesClearedAt` 过滤清空前已存在的他人活动，不改动他人活动文档与他人足迹；边界：他人活动后续被更新会重新出现，暂不建隐藏表
- 2.0.3.0 待办：① 上线后看后台是否开放流量主（个人主体累计 100 UV 即可开通）与「喜欢开发者」赞赏（0 抽成），再代码接入 Banner；② #1 报名截止时间（用户待定是否做）
- 回复使用简体中文
