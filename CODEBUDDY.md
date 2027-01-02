# Footballer 小程序 · AI 协作规则

## 项目定位
微信原生小程序（足球活动/约球组织）：发布活动、报名/请假、附近球场、订阅消息通知、分享。
仓库：https://github.com/frozamilan1899/miniprogram-footballer.git

## 技术栈与目录
- 原生小程序（无 Taro / uni-app），云开发 + 云数据库
- `miniprogram/`：主程序；`pages/` 12 个页面（空壳 `match` 已删除）；`common-js/util.js`；`common-style/`；`images/`
- `cloudfunctions/`：3 个现役云函数 `login`、`activities`、`userSettings`（旧通知相关 4 个已删除）
- UI 组件：Vant Weapp 1.3.0，已构建在 `miniprogram/miniprogram_npm/@vant/weapp/`，页面直接按相对路径 `import`，**不要**随意删除或重建该目录
- 根目录 `package.json` 仅用于依赖声明；根 `node_modules` 已移出项目并加入 `.gitignore`，不要恢复

## 不可随意改动的关键配置
- `miniprogram/common-js/cloudConfig.js`：云环境 ID `footballer-dev-d4ggyq0ypd9125b86`（微信体验版 6 个月，长期用个人版）与订阅消息模板 ID；**不要在业务代码里硬编码环境 ID 或模板 ID**
- `cloudfunctions/activities/config.js`：订阅模板 ID 与 `miniprogramState`（测试用 `trial`/`developer`，正式发布改回 `formal`），需与 `cloudConfig.js` 保持一致
- `project.config.json`：AppID `wx0d46f913bb3935e6`，`libVersion` 3.7.8
- 数据库集合（新环境）：`activities`（ADMINWRITE，读写全部走云函数；`list` / `nearby` 均按 20 条远端分页，云端按距离与时间筛选；本地缓存 `footballer_local_activities` 仅用于离线兜底与统计）、`footprints`（按真实 OPENID 隔离的个人足迹快照，与活动文档解耦，删除活动不影响他人足迹；清空全部数据只删自己的足迹；发布者将成员从报名/请假名单移除时视为「未参与」，同步删除该成员足迹快照是预期行为；发布者删除自己发布的活动时一并清掉自己的足迹快照，他人参与者的足迹仍保留）、`userSettings`（按真实 OPENID 隔离，存名称备注/常用位置/发布偏好；头像仍存本地）
- 身份与定位约定：真实身份以 `cloudOpenId` 为准，备份恢复与清空数据不覆盖它，本地活动 `_openid` 统一归一化；当前位置优先 `wx.getFuzzyLocation`，成功写入 `footballer_last_coordinate`，失败回退「上次成功定位 → 首个常用位置 → 默认坐标」（`common-js/userLocation.js`）；常用位置只能通过地图选点创建（已移除「手动填写」，避免场地坐标取成用户当时所在位置导致附近距离、50km 过滤与导航失真），定位失败也不再一律落到西安默认坐标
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
- 当前阶段：2.0.3.1 体验版（2.0.2.5 审核被拒后先修产品内发现的问题，上线/申诉策略稍后讨论）；商业化（流量主/赞赏）留待后续版本
- 产品定位：面向各种足球群管理者的通用约球与「足迹」记录工具；足迹页只做统计与近期记录展示，不生成图片海报
- 已确认的本地单机版设计决策：
  - 报名/请假：保留入口与 `signUpList`/`askForLeaveList` 字段，语义改为「本地参与名单 / 请假名单」，手写姓名、不挂 openid，为未来接云保留字段兼容
  - 「附近」tab：保留三 tab 结构，展示他人创建的活动（排除自己发布的，过去 3 天内及未来），距离/时间在云端筛选并按 20 条远端分页，不写入共享缓存
  - 删除：只保留「删除本地活动」，二次确认后从 `footballer_local_activities` 移除，移除「删除他人活动/仅删自己报名」分支
  - tabBar 与页面文件暂不调整，其余空壳文件（`calDate.wxs` 等）清理留到最后阶段
- 输入与展示约定：活动主题用可换行文本框、最多 100 字；首页/附近/邀请页/足迹列表/分享标题统一展示前 20 字并以 … 截断；分享标题格式为「时间 · 地点｜主题」，不加「咱们球场见」前缀；名称备注超过 20 字提示拦截、不静默截断；个人设置云端读写串行排队，避免旧值覆盖新值；场地可选 `location.court`（球场细分，最多 20 字），只在常用位置维护（地图选点后展开表单补填），编辑页不再显示细分输入行；常用位置的新增/删除一律「云端保存成功后再落本地」（`cloudUserSettings.saveField` 内部写本地缓存），云端失败时本地保持不变并提示重试，避免未上云的本地改动被下次 `syncFromCloud` 覆盖；展示为「主场地 · 细分」，导航与分享标题带细分，足迹统计仍按 `location.name` 归并
- 附近页边界：「附近」卡片仅展示他人活动摘要，不提供点击进入详情或在线报名入口，避免社交互动带来的内容风险与隐私问题；附近只展示同城活动，云函数 `nearby` 服务端硬上限 50km（前端「所有距离」文案不变，仍可选 1/5/10km），更远的活动一律不返回；`nearby` 按当前卡片展示所需字段投影（含 `showTime`、`signUpCount`），不下发名单与身份数据，以后附近页做复杂再相应扩展；首次进入用 `locationReady` 门控，定位完成前不发列表请求，并以 `requestSeq` 丢弃过期响应，防止旧坐标结果覆盖真实定位结果；时间口径为「只看未来」——云函数 `nearby` 只查 `time >= now`，已开球（进行中 / 已结束）的活动一律不返回，前端「所有时间 / 三天 / 一周 / 半个月以内」是未来 N 天的上界；首页 `onShow` 只在 `syncToCache` 后拉一次第 1 页
- 已实现（2.0.2.5 / 2.0.2.6）：#11 常用场地细分「几号球场」（`location.court` 贯穿常用位置、编辑页、邀请页、首页/附近、分享载荷与 `activities`/`userSettings` 两个云函数的 cleanLocation）；#5 活动复制（仅自己发布的活动可左滑，「复制」在「删除」左侧，卡片分割线下方左侧保留管理/查看/回顾入口、右下角「左滑复制｜删除」提示；复制带出主题/时长/人数/场地进入新建态，清空时间与名单，不自动带出上一场配置）；已移除足迹海报生成与相册保存功能
- 清空体验：「清理已结束活动」统计与删除范围均限定「我发布的」，且「已结束」与三态口径一致（`util.getActivityStatus(...).code === 'ended'`，即开球时刻 + 时长已过），进行中的活动不会被计入或清理；清空全部数据改串行（先 `activities.clearMine` 删自己的活动与足迹，再 `userSettings.clear` 清配置并写下 `activitiesClearedAt`，最后 `syncToCache`）；`activities.list` 按 `updateTime < activitiesClearedAt` 过滤清空前已存在的他人活动，不改动他人活动文档与他人足迹；边界：他人活动后续被更新会重新出现，暂不建隐藏表
- 并发写入与增量保存：云函数 `activities` 的 `memberAction`（报名/请假）、`subscribeAction`、`removeMemberAction`、`renameAction`、`updateAction`、`removeAction` 统一走 `withActivityTransaction`（`db.startTransaction()` 读-改-写/删单条活动文档，冲突自动重试 4 次），避免少量并发下名单互相覆盖；订阅名额消费 `consumeSubscription` 也在事务内完成，足迹与通知发送 `sendTargets` 在事务提交后处理。活动文档以 `version` 作并发版本号（事务写操作自动 +1，老文档视为 0）；编辑页保存不再整份提交 `signUpList`/`askForLeaveList`，而是记录打开时的名单快照并 diff 出 `memberOps`（add/remove/change）连同 `baseVersion` 提交，`applyMemberOps` 在事务内把 ops 重放到云端最新名单上（幂等、不提示冲突），从而保存活动字段时不会覆盖期间新增的报名/请假。删除活动的通知口径：`removeAction` 与 `removeBatch` 一致，只在活动**未开球**时消费 `subscribedForCancel` 订阅名额并给订阅者发送「活动取消」通知（通知对象是订阅者，不要求已报名），已开球/已结束的活动删除时静默（避免给历史订阅者误发取消通知）；`clearMine` 静默
- 名单身份模型（已取消代填）：名单条目 `{ openid, content, close }` 只能代表本人，`openid` 是真实参与者身份，**发布者不能替他人报名或请假**。不变量：同一活动里一个 openid 最多一条，且报名/请假互斥。写入只有「本人报名/请假」一条路径（`memberAction`，按 openid 过滤两个列表后写入）；`applyMemberOps` 的 `add` 只能加自己（带他人 openid 直接拒绝）、`change` 只能改自己、`remove` 限本人或发布者；`buildRecord` 不再把缺失 openid 的条目补成发布者（历史无身份条目保持 `openid` 为空）。改名走新增的 `rename` action（只改本人那一条，不改变报名/请假归属）。移除走 `removeMemberAction`：**只删匹配到的第一条**（有 openid 按身份+姓名匹配，历史无身份条目按姓名匹配且仅发布者），删带身份的条目才同步 `removeFootprint`。前端：编辑页去掉姓名输入框，只留「+ 我报名 / + 我请假」（用自己备注名），点自己的名字可改名；`decorateMembers` 计算每条的 `mine` 与 `canDelete`，`×` 只对「发布者或本人」渲染，`buildMemberOps` 只产出本人条目的 ops
- 进行中只读：云函数 `isActivityLocked` 与前端 `getActivityStatus` 口径一致，开球时刻起（`now >= time`）一律拒绝报名、请假、订阅、编辑、改名与移除成员；`time + duration * 60000` 用于区分「进行中」与「已结束」
- 足迹口径：只统计报名参与，「请假」视为未参与（请假不写足迹快照，从报名改为请假会移除已有快照；回填跳过仅请假活动；`footprintAction` 兼容清理历史遗留的「请假」快照；`updateAction` 的 `memberOps` 增删报名也会按差异补写/删除对应 openid 的足迹快照，失败只记日志不影响保存）。收到请假人次仍在「我的球局」统计卡片单独展示。「今年球局」按开球时间的北京时间（UTC+8）年份判断（`beijingYear`，避免云函数 UTC 时区把元旦凌晨算到上一年）；发布者编辑活动的主题 / 时间 / 展示时间 / 场地名后，`syncFootprintFields` 同步该活动全部足迹快照的展示字段（不改 `status`/`counted`/`hosted`），失败只记日志；「我的足迹」统计卡片每项标签下带一行小字说明口径（「今年球局」年份由 `currentYear` 动态传入）
- 邀请页读取边界：`activities.get` 也需微信身份，按 id 返回脱敏视图——活动公开信息 + 名单姓名与 `mine` 本人标记 + 服务端算好的 `myStatus`/`isPublisher`，不下发任何 `openid`、`_openid`、`referredOpenIds` 与订阅名单；分享链接即凭证，打开者仍可见分享页全部展示内容。编辑页发布者另走 `activities.manage` 读取含名单 openid 与 `version` 的完整文档，非发布者回退 `get` 只读视图。邀请页拉取失败后保留分享快照并可自动重试：`onShow` 在无在途请求时刷新（首次失败后再进入/返回即重试），并用 `wx.onNetworkStatusChange` 在联网恢复且尚未加载成功时自动重试（`onUnload` 取消监听）；`loadCloud` 以 `cloudLoading` 避免并发重复请求，报名/请假成功后的刷新在忙时排队一次（`cloudPending`）。**写操作返回值同样脱敏**：`signUp`/`askForLeave`/`rename`/`removeMember`/`update`/`create`/`importBatch` 一律返回 `toWriteView`——非发布者与邀请页同款脱敏视图（名单只有姓名与 `mine`，无 `openid`/`referredOpenIds`/订阅名单）；发布者本就可通过 `manage` 读完整文档，故额外回传 `_openid`、`version` 与完整名单，保证保存后仍能继续管理成员。`subscribe` 只返回活动 id，不回传订阅名单；`cloudActivities.refreshOne` 写入本地缓存时合并保留已有的 `_openid`/`version`，避免权限判断与版本号被抹掉。编辑页打开已有活动时**始终优先读云端**（发布者 `manage`，其他人 `get`，云端明确「活动不存在」时不回退缓存），本地缓存仅在云端不可用时做只读兜底；`manage` 失败回退的脱敏视图用 `maskedView` 标记，此时发布者不能移除他人成员（前端不渲染他人 `×` 并提示联网后重试）
- 场地坐标保护（2.0.2.6）：编辑页新增 `locationChosen` 标记——用户从常用位置选定场地、打开已保存活动、或从首页复制草稿时置为 true，此后异步返回的 `resolveCurrentCoordinate` 结果**不再覆盖** `activityInfo.location`（否则场地名对、坐标被用户当前 GPS 顶掉，附近距离与导航全错）；`currentLocation` 与 `activityInfo.location` 不再共用同一对象引用
- 首页分页并发保护（2.0.2.6）：`loadActivitiesPage` 加 `loading` 在途标记（`onReachBottom` 在途时直接返回，避免同一批 20 条被追加两次）与 `requestSeq`（`onQuery`/下拉刷新可抢占旧请求，过期响应丢弃，避免已加载的第 2/3 页被清掉）；翻页结果按 `_id` 去重；下一页 `skip` 用 `loadedCount`（已从服务端消费掉的条数）而不是去重后的列表长度；上拉失败保留已加载列表，不再整体回退缓存
- 归属判定保守化（2.0.2.6）：首页 `canSwipe`、清理页 `isOwnActivity`、编辑页缓存兜底的 `publisher` 都要求**必须存在 `_openid`** 且匹配当前身份；缺少 `_openid` 的脱敏条目不再被当成「我发布的」。`cloudActivities.refreshOne` 在缓存无该活动且返回的是脱敏视图（无 `_openid`）时不再新增，避免半份文档污染离线缓存与统计
- 备份恢复（2.0.2.6）：`dataManage.importBackup` 改为调用 `cloudActivities.restoreActivitiesFromBackup`——先 `syncToCache` 拉云端权威列表，备份里**我发布的**且云端已不存在的活动（含从未上云的 `local_act_` 与被删除的云端活动）重新上云，**名单里的他人报名原样保留**（见「写入路径的两条语义」）；云端仍存在的以云端为准，他人活动一律不重建；确认弹窗文案同步改为「备份中我发布的、云端已不存在的活动会重新上传」
- 名单身份校验覆盖创建路径（2.0.2.6）：**新建活动**（`create`）经 `sanitizeMemberListsForCreate` 只保留本人条目，他人 openid 与历史无身份条目一律不写入，且报名/请假互斥（同时出现保留报名），与 `update` 路径口径一致
- 写入路径的两条语义（2.0.2.6，重要）：**「取消代填」是产品交互约束，不是数据脱敏要求**。「新建活动」走 `create` 只保留本人条目（防御构造请求）；「备份恢复 / 本地活动首次上云」走 `importBatch`，语义是**把历史真实数据原样搬回云端**，必须保留名单里的他人 openid 与历史邀请关系，否则恢复出来的活动只剩空壳、备份失去意义。实现：`buildRecord(event, openid, { restore })` 按 `restore` 分流，`importBatch` 固定传 `restore: true` → `sanitizeMemberListsForRestore` 只做一致性收敛（同一 openid 同一活动最多一条、报名/请假互斥保留报名、丢弃空展示名、历史无 openid 条目原样保留），**不做身份裁剪**；`referredOpenIds` 经 `cleanReferredOpenIds` 保留备份原值并确保含发布者。恢复时**保留原云端 `_id`**（`local_act_` 前缀除外，交给云端分配），这样他人的足迹快照与既有分享链接仍指向同一场活动；云端已存在同 `_id` 则跳过（返回 `skipped`），绝不重复创建。**订阅名单不还原**（一次性授权，避免凭旧授权发通知）；**不代写他人足迹快照**（他人数据不由发布者代写）
- 备份完整性依赖缓存身份（2.0.2.6）：备份导出的是本地缓存，而写操作返回的是脱敏视图，因此 `cloudActivities.refreshOne` 合并时除保留 `_openid`/`version` 外，还需用 `keepMemberIdentity` 把脱敏名单（只有 `content` + `mine`）按展示名从旧缓存**回填他人 openid**（本人条目优先匹配；缓存里没有的名字保持无身份，不臆造）。否则一次报名就会把缓存里整份名单的身份抹掉，备份文件本身就缺身份，恢复自然丢他人报名
- 恢复幂等（2.0.2.6）：带真实云端 `_id` 的备份活动靠「云端同 `_id` 已存在则跳过」保证幂等；**`local_act_` 与无 ID 条目永远拿不到这个保护**（服务端绝不把 `local_act_` 当云端 ID），因此 `importBatch` 对这类条目额外按「发布者 `_openid` + 主题 `subject` + 开球时间 `time`」签名查重（`findSameSignature`），命中则计入 `skipped` 并跳过，保证同一份备份重复导入、或上次导入成功但响应丢失后重试都不会产生重复活动。查重失败只记日志不阻断恢复（宁可重复一次，也不让用户数据恢复不出来）。签名只在本人的活动之间比较，不会误伤他人同主题同时段的活动。**已知边界**：若活动恢复后又被改了主题或时间，再导入旧备份仍会新建一份——签名只能识别「未被改动」的同一场活动
- 批量删除与首页筛选（2.0.3.1）：`activities.removeBatch` action（一次调用删多场，只删 `_openid === openid` 的活动、逐条走事务删除并顺带清自己的足迹快照，返回 `{ removed, failed }`）；通知口径已与 `removeAction` 对齐为未开球活动通知订阅者（已结束活动因走同一口径仍静默）；「清理已结束活动」由 N 次云调用改为一次；删除成功后即使 `syncToCache` 失败也按服务端返回的删除数提示成功，不再误报「清理失败」。首页新增筛选「全部 / 我发布的 / 我参与的」（`mine` = 自己发布 `canSwipe`；`joined` = 我在报名或请假名单里，包含自己发布并自己报名的活动），筛选为客户端对已加载列表过滤，筛选后不足一屏且 `hasMore` 时自动续拉下一页（最多连续补 10 页）；列表标题为「近期活动 已加载 N 场 · 点「管理」批量删除」单行展示（`N` 按当前筛选可见条数，窄屏省略尾部）。多选删除入口在列表标题行右侧「管理」（字号与筛选胶囊一致）：进入后隐藏顶部栏与筛选、暂时展示全部活动、左滑禁用并隐藏「左滑复制｜删除」提示（`right-width = 0`），仅自己发布的活动显示勾选圈且可点选，他人活动置灰并标注「他人发布 · 不可选」；底部固定操作栏「全选我发布的 / 删除 N 场」（含取消全选），确认弹窗只保留标题与「删除后无法恢复，活动与名单将一并移除」；删除时 `local_act_` 只删本地存储、云端活动每 200 个一批调用 `removeBatch`（部分失败保留未删项并合并提示），成功后本地剔除并按成功删除的云端条数回退 `loadedCount` 游标；首页 `onPullDownRefresh`/`onReachBottom` 在多选态下不触发，切走页面再回来会退出多选态；多选态顶部「已选 N 场 / 完成」与提示条用 `position: sticky` 吸顶
- 加载反馈与编辑页交互（2.0.3.1）：邀请页无快照时首次加载显示骨架，有快照显示「实时名单同步中…」，联网恢复自动重试；足迹记录页加载中用 3 条卡片骨架；清理数据页首屏同步期间显示「— / 同步中…」不闪 0；首页上拉加载与筛选补页显示小转圈「加载中…」；我的足迹占位数字加呼吸动效；发布偏好、编辑页发布/保存按钮提交中禁用并显示「保存中... / 发布中...」防重复点击。附近页 `dataLoaded` 仅在首次请求真正返回后置 true，加载中显示 3 张骨架卡，失败显示「重新加载」不误判为空。编辑页「进行中」活动打开不再弹「活动已过期」（仅已结束弹，但仍只读）；日期时间行改为与活动时长/参与人数一致的单行布局（整行可点、选中显示绿色、未选灰色占位、过期置灰）；日期时间选择器未选择时默认定位到下一个整点或半点（`calDate.wxs` 按 30 分钟向上取整），最小可选时间同步对齐
- 备份恢复与请求链路边界修复（2.0.3.1 补充）：`localSettings.applyBackupData` 导入前先清空所有可备份项再写入备份值（备份缺失的备注/常用位置/偏好/活动回到默认，不再沿用旧值）；导入时无论云端是否就绪都写 `footballer_pending_restore` 待补传标记，`cloudReady` 时立即由 `backupRestore.resumePendingRestore` 补传设置与备份活动，未就绪或失败时保留标记、登录就绪后由 `app.resumeAfterCloudReady` 自动重试，`cloudUserSettings.syncFromCloud` 遇到待补传标记跳过云端覆盖；`clearAllLocalData` 同步清除标记。首页批量删除删光已加载活动且 `hasMore` 时自动重拉第一页；筛选下可见 0 条且 `hasMore` 时显示「点击继续加载」入口；进入多选与开始批量删除会 `discardPendingList` 丢弃在途列表请求；首页第一页用缓存中 `local_act_` 合并展示；`local_act_` 在首页删除、编辑页打开/保存/报名请假/改名/移除成员/订阅、分享均走本地逻辑，不再当云端 ID 调用。清理已结束活动未同步完成时拦截点击，超过 200 场分批 `removeBatch`。备注输入保留原名（允许空格），保存时再 trim。邀请页已加载过实时数据后刷新失败保留实时内容与报名入口并轻提示；附近页下拉刷新失败已有列表时保留旧列表。编辑页写操作返回完整视图时复位 `maskedView`（从 manage 回退 get 后保存成功可继续管理成员）。数据边界「`list` 返回完整文档」暂不处理（用户决定）
- 备注回写（2.0.2.6）：`note.js` 的保存与删除都通过 `notifyPreviousPage` 回写来源页（`mine` / `editActivity`），编辑页删除备注后「+ 我报名」不再使用已删除的旧名字
- 展示口径（2.0.2.6）：首页/附近页计数文案改为「已加载 X 场」（原「共 X 场」只是当前已加载条数）；足迹入口只显示「N 条」，「我的足迹」统计卡片每项带口径小字，足迹列表页右侧固定标注「最近 20 条参与记录」；编辑页场地引导文案去掉已移除的「手动填写」
- 2.0.3.1 待办：① 上线后看后台是否开放流量主（个人主体累计 100 UV 即可开通）与「喜欢开发者」赞赏（0 抽成），再代码接入 Banner；② #1 报名截止时间（用户待定是否做）
- 已记录但本轮不改（2.0.2.6 审查遗留）：
  - 邀请页云端明确返回「活动不存在」时仍保留分享快照展示，用户可能白跑一趟（应区分「活动不存在」与「网络失败」）
  - 邀请页报名/请假不写名称备注、不订阅通知，与编辑页（备注名 + 订阅入口）不一致
  - 编辑页保存 / 报名 / 移除成员后 `refreshListPage` 会把首页重置回第 1 页，列表滚动位置丢失
- 回复使用简体中文

## 2.0.4.0（精简版 lite，审核规避 UGC 改动）

- 取消自由文本输入：活动主题、名单自定义名称、名称备注、场地手输三项、发起人备注全部移除；`pages/note` 已删除（app.json 同步）。
- 新增结构化字段 `activityType`（单选枚举，客户端 `common-js/activityTypes.js` 与服务端 `cloudfunctions/activities/config.js.activityTypes` 两处保持一致）：`pickup 约球 / friendly 友谊赛 / match 正式比赛 / training 队内训练 / coaching 教学培训 / other 其他`；云函数 create/update 白名单校验，`list/manage/get/nearby` 均返回；旧客户端不传该字段时存空串，旧活动无类型不显示徽标，编辑页发布者默认选中「约球」。
- 活动标题 = 场地名（`util.activityTitle`，无场地为「待定场地」）；云函数仍必填的 `subject` 字段由客户端派生后提交（`cloudActivities.create/update/importPending`），旧版 2.0.3.1 读 lite 数据时标题也显示场地名；`restoreActivitiesFromBackup` 不再要求备份条目带 subject。
- 报名/请假/改名改为底部弹层 + 微信官方 `<input type="nickname">`，展示名存 `content`（≤20 字符，客户端按字符截断与云端一致）；云函数名单操作协议不变。
- 分享标题为「足球活动邀请 · {活动类型} · M月D日 HH:mm」（`activityTypes.labelOf`，无类型 / 非法类型退化为「足球活动邀请 · M月D日 HH:mm」）；链接只带 `id,t,d,n,a,ty,c,e`（`sharePayload.js`），旧链接带 `s/r` 仍可解析；旧客户端打开仅带 id 的链接自动走云端加载。
- 常用位置页只保留地图选点（名称/地址直接用地图返回，court 留空），进页选点成功即保存云端。
- 足迹记录：标题 = 日期 + 场地名，副行 = 场地地址（云函数 footprints 快照新增 `address` 字段，`myFootprint` 返回）；足迹「我创建的」统计项与各页文案统一为工具口径（创建/邀请/创建人，不再出现「发布/转发」）。
- 首页顶栏固定「我的球局」+「+ 新活动」，不再显示头像与名称备注；我的页头像旁仅提示「头像仅本机保存」。
- 测试：`/tmp/test_footballer_lite.js` 60 条通过；旧 `test_footballer_*.js` 中关于主题/备注/旧文案的断言已过时（mock 未提供新模块），非产品回归。
- 2.0.4.0 审查修复（同版本内）：邀请页昵称弹层补 z-index=250（避免被底部栏遮挡）；云函数昵称统一按码点截 20（sliceChars，防 emoji 截坏）并把错误文案改为「请填写昵称」；`myFootprint` 对旧快照缺 address 的按 activityId 懒回填，客户端兜底「地址未记录 / 待定场地」；编辑页登录就绪后为创建人补默认「约球」；昵称弹层底部安全区与按钮宽度；首页空态文案统一「创建第一场球局」；常用位置保存中按钮禁用态并清理 manual-* 死样式；启动清理旧 `footballer_name_note` 本地存储。
- 订阅消息取值（方案 B）：thing1 活动名称 =「类型 · 场地」（按码点截 17），thing3/thing5 地点 = 地址（截 20，无地址显示「地址详见邀请页」）；类型中文名见 `config.activityTypeLabels`，旧无类型活动退化为场地名。
- 2.0.4.0 有意不改的已知项：lite 保存会用场地名覆盖旧活动 subject（按设计）；`/tmp` 旧回归测试口径过时（以 test_footballer_lite.js 64 条为准）；「其他」类型会出现在分享标题。

## 2.0.4.1（找球场：附近 tab 改为场地查询）

- 云函数（只加不改）：新增 `venues` 集合（poiKey=名称+坐标5位 去重，useCount 仅内部排序，不存 openid）；`create` / `update（仅 location 变更）` / `importBatch` 成功后 `upsertVenue` 聚合；新增 `venueSearch` action（50km 上限、keyword 选填、按距离排序分页，只回 名称/地址/坐标/距离）；`nearbyAction` 保留供 2.0.3.1。
- 前端：新增 `pages/venues`（找球场列表 + 详情弹层：地图预览 / 打开导航 / 在这里创建活动）；tabBar「附近」→「球场」；`pages/nearby` 移出 app.json 归档保留；编辑页支持 `?venue=1` 从 storage `footballer_venue_pick` 带入选定球场（locationChosen 置真，防定位覆盖）。
- 距离档位：全部距离 / 1km / 5km / 10km / 50km（服务端上限），单胶囊 + showActionSheet。
- 测试：`/tmp/test_footballer_venues.js` 28 条通过；lite 回归 64 条通过。
