// 活动数据云函数：所有读写经服务端校验 OPENID，客户端集合权限为 ADMINWRITE
const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

const db = cloud.database()
// 事务使用 throwOnNotFound:false，文档不存在时返回空 data 而非抛错
const txDb = cloud.database({ throwOnNotFound: false })
const activities = db.collection('activities')
const footprints = db.collection('footprints')
const venues = db.collection('venues')
const userSettings = db.collection('userSettings')
const config = require('./config.js')

// 活动类型白名单（config.activityTypes）：结构化枚举；缺省 / 空串视为未设置，兼容老客户端
function cleanActivityType(raw) {
  const type = String(raw || '').trim()
  if (!type) return ''
  return config.activityTypes.indexOf(type) !== -1 ? type : ''
}

function fail(message) {
  return { ok: false, error: message }
}

function ok(data) {
  return { ok: true, data: data }
}

function cleanNumber(value, fallback) {
  const num = Number(value)
  return Number.isFinite(num) ? num : fallback
}

function cleanCount(value) {
  const num = parseInt(value, 10)
  if (!Number.isFinite(num) || num < 0) return 0
  return Math.min(100, num)
}

function cleanLocation(raw) {
  const loc = raw && typeof raw === 'object' ? raw : {}
  return {
    longitude: cleanNumber(loc.longitude, 0),
    latitude: cleanNumber(loc.latitude, 0),
    name: String(loc.name || '').trim().slice(0, 40),
    court: String(loc.court || '').trim().slice(0, 20),
    address: String(loc.address || '').trim().slice(0, 80)
  }
}

// 规范化后的场地比较：编辑保存时前端会带回完整 location，只有真正改了场地才写 patch 并聚合 venues
function sameLocation(a, b) {
  if (!a || !b) return !a && !b
  return cleanNumber(a.longitude, 0) === cleanNumber(b.longitude, 0) &&
    cleanNumber(a.latitude, 0) === cleanNumber(b.latitude, 0) &&
    String(a.name || '') === String(b.name || '') &&
    String(a.court || '') === String(b.court || '') &&
    String(a.address || '') === String(b.address || '')
}

// 按字符（码点）截断：与客户端 Array.from(...).slice(0, 20) 口径一致，
// 避免含 emoji 的微信昵称被按 UTF-16 码元截短甚至切碎代理对
function sliceChars(value, max) {
  const chars = Array.from(String(value === undefined || value === null ? '' : value))
  return chars.slice(0, max).join('')
}

function cleanMemberList(list) {
  if (!Array.isArray(list)) return []
  return list.map(function (item) {
    return {
      openid: item && item.openid ? String(item.openid) : '',
      content: sliceChars(String((item && item.content) || '').trim(), 20),
      close: !!(item && item.close)
    }
  })
}

async function getById(id) {
  const res = await activities.doc(id).get()
  return res.data
}

// 事务内读-改-写单个活动文档，避免少量并发报名/请假/订阅时名单与订阅名额互相覆盖。
// compute 返回 { patch } 表示更新，{ remove: true } 表示删除；返回 fail(...) 等无操作结果表示回滚；返回 null 表示文档不存在。
// 事务冲突时自动重试，最多 4 次；足迹与通知在事务提交后再处理。
async function withActivityTransaction(id, compute) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const transaction = await txDb.startTransaction()
    try {
      const col = transaction.collection('activities')
      const res = await col.doc(id).get()
      const existing = res && res.data
      if (!existing) {
        await transaction.rollback()
        return null
      }
      const result = compute(existing)
      if (!result || (!result.patch && !result.remove)) {
        await transaction.rollback()
        return result
      }
      if (result.remove) {
        await col.doc(id).remove()
      } else {
        // 所有事务写操作统一递增 concurrentToken（version），老文档缺失视为 0
        result.patch.version = (Number(existing.version) || 0) + 1
        await col.doc(id).update({ data: result.patch })
        if (result.saved) result.saved.version = result.patch.version
      }
      await transaction.commit()
      return result
    } catch (err) {
      try { await transaction.rollback() } catch (e) {}
      if (attempt === 3) throw err
      await new Promise(function (resolve) { setTimeout(resolve, 50 * (attempt + 1)) })
    }
  }
}

// 把增量名单操作重放到云端最新名单上：op 表达的是「意图」，不依赖客户端快照，重复执行也幂等
// 取消代填后，名单条目只能代表本人：add 只能加自己，change 只能改自己，remove 限本人或创建人
// ops: [{ list: 'signUpList'|'askForLeaveList', op: 'add'|'remove'|'change', openid?, content?, newContent? }]
function applyMemberOps(existing, ops, openid) {
  if (!Array.isArray(ops) || !ops.length) return null
  if (ops.length > 50) return fail('单次名单操作过多')
  const isPublisher = existing._openid === openid
  const signUpList = cleanMemberList(existing.signUpList)
  const askForLeaveList = cleanMemberList(existing.askForLeaveList)

  function findSelf(list) {
    for (let i = 0; i < list.length; i++) {
      if (list[i].openid && list[i].openid === openid) return i
    }
    return -1
  }

  function findLegacyByName(list, content) {
    for (let i = 0; i < list.length; i++) {
      if (!list[i].openid && list[i].content === content) return i
    }
    return -1
  }

  function findByOpenid(list, target) {
    for (let i = 0; i < list.length; i++) {
      if (list[i].openid && list[i].openid === target) return i
    }
    return -1
  }

  for (const raw of ops) {
    const op = raw && typeof raw === 'object' ? raw : {}
    const listKey = op.list === 'signUpList' || op.list === 'askForLeaveList' ? op.list : ''
    const kind = String(op.op || '')
    if (!listKey || ['add', 'remove', 'change'].indexOf(kind) === -1) return fail('名单操作格式不正确')
    const target = listKey === 'signUpList' ? signUpList : askForLeaveList
    const other = listKey === 'signUpList' ? askForLeaveList : signUpList
    const opOpenid = String(op.openid || '').trim()
    const content = sliceChars(String(op.content || '').trim(), 20)
    const newContent = sliceChars(String(op.newContent || '').trim(), 20)

    if (kind === 'add') {
      if (!content) return fail('请填写昵称')
      // 不允许代他人报名或请假
      if (opOpenid && opOpenid !== openid) return fail('只能报名或请假本人')
      const idx = findSelf(target)
      if (idx === -1) {
        target.push({ openid: openid, content: content, close: true })
      } else {
        target[idx].content = content
      }
      // 与 memberAction 一致：报名与请假互斥
      const otherIdx = findSelf(other)
      if (otherIdx !== -1) other.splice(otherIdx, 1)
    } else if (kind === 'remove') {
      // 优先按 op 指定的身份定位（创建人移除他人），否则按姓名匹配历史无身份条目
      let idx = opOpenid ? findByOpenid(target, opOpenid) : -1
      if (idx === -1 && content) idx = findLegacyByName(target, content)
      if (idx === -1) continue
      const member = target[idx]
      if (member.openid) {
        if (member.openid !== openid && !isPublisher) return fail('只有创建人或本人可以移除该成员')
      } else if (!isPublisher) {
        return fail('只有创建人可以移除该成员')
      }
      target.splice(idx, 1)
    } else if (kind === 'change') {
      if (!newContent) return fail('请填写昵称')
      const idx = findSelf(target)
      if (idx === -1) return fail('只能修改自己的名字')
      target[idx].content = newContent
    }
  }
  return { signUpList: signUpList, askForLeaveList: askForLeaveList }
}

// 「今年」按北京时间（UTC+8）取年份：云函数运行在 UTC，直接用本地年份会让
// 元旦凌晨（北京时间 0:00-8:00）开球的活动被算到上一年
function beijingYear(ts) {
  return new Date(Number(ts || 0) + 8 * 3600 * 1000).getUTCFullYear()
}

// 与前端三态口径一致：开球时刻起（进行中 / 已结束）不再接受报名、请假、订阅和编辑
function isActivityLocked(existing, now) {
  const start = Number(existing.time) || 0
  return start > 0 && now >= start
}

// 在事务内原子消费一次订阅名额，返回需要写回的 patch 与本次通知目标
function consumeSubscription(existing, kind, excludeOpenid) {
  const isCancel = kind === 'cancel'
  const field = isCancel ? 'subscribedForCancel' : 'subscribedForProgress'
  // 兼容旧字段：历史 subscribedOpenIds 视为同时订阅了两类通知
  let subs = Array.isArray(existing[field]) ? existing[field] : null
  if (!subs && Array.isArray(existing.subscribedOpenIds)) subs = existing.subscribedOpenIds
  subs = subs || []
  const targets = subs.filter(function (o) { return o && o !== excludeOpenid })
  if (!targets.length) return null
  // 只消费实际收到通知的人；操作者本人若之前订阅过，保留其次数
  const remain = subs.filter(function (o) { return o && o === excludeOpenid })
  const patch = {}
  patch[field] = remain
  return { patch: patch, targets: targets }
}

let footprintsReady = false
async function ensureFootprints() {
  if (footprintsReady) return
  try {
    await db.createCollection('footprints')
  } catch (e) {}
  footprintsReady = true
}

let venuesReady = false
async function ensureVenues() {
  if (venuesReady) return
  try {
    await db.createCollection('venues')
  } catch (e) {}
  venuesReady = true
}

// 找球场数据源（2.0.4.1）：活动创建 / 编辑 / 恢复成功后，把用过的场地聚合进 venues 集合。
// 场地全部来自地图选点（腾讯地图 POI），无任何用户自由文本；去重键 = 名称 + 坐标（精度 5 位）。
// useCount 仅内部排序用，对外不返回 openid 与任何计数。
async function upsertVenue(location) {
  const name = String((location && location.name) || '').trim().slice(0, 40)
  const longitude = cleanNumber(location && location.longitude, 0)
  const latitude = cleanNumber(location && location.latitude, 0)
  if (!name || (!longitude && !latitude)) return
  const address = String((location && location.address) || '').trim().slice(0, 80)
  const poiKey = name + '|' + longitude.toFixed(5) + '|' + latitude.toFixed(5)
  const now = Date.now()
  await ensureVenues()
  const _ = db.command
  const res = await venues.where({ poiKey: poiKey }).limit(1).get()
  const existing = res.data && res.data[0]
  if (existing) {
    const patch = { useCount: _.inc(1), lastAt: now }
    if (address && !existing.address) patch.address = address
    await venues.doc(existing._id).update({ data: patch })
  } else {
    await venues.add({ data: {
      poiKey: poiKey,
      name: name,
      address: address,
      longitude: longitude,
      latitude: latitude,
      useCount: 1,
      firstAt: now,
      lastAt: now
    } })
  }
}

// 旧快照缺 address（2.0.4.0 前生成的足迹）：按 activityId 从活动文档回填一次；
// 活动已被删除的保持为空，由客户端兜底显示「地址未记录」
async function backfillFootprintAddresses(openid, list) {
  const missing = {}
  list.forEach(function (fp) {
    if (fp && !fp.address && fp.activityId) missing[fp.activityId] = true
  })
  const ids = Object.keys(missing)
  if (!ids.length) return
  const _ = db.command
  try {
    for (let i = 0; i < ids.length; i += 50) {
      const chunk = ids.slice(i, i + 50)
      const res = await activities.where({ _id: _.in(chunk) }).get()
      const map = {}
      ;(res.data || []).forEach(function (act) {
        map[act._id] = String((act.location && act.location.address) || '')
      })
      for (const id of chunk) {
        if (!map[id]) continue
        await footprints.where({ _openid: openid, activityId: id }).update({ data: { address: map[id] } })
      }
    }
  } catch (err) {
    console.warn('backfill footprint address failed:', err && (err.errCode || err.message))
  }
}

// 个人足迹快照：与活动文档解耦，活动被删除不影响参与者历史足迹
async function upsertFootprint(openid, activity, status, counted) {
  if (!openid || !activity || !activity._id) return
  await ensureFootprints()
  const data = {
    subject: String(activity.subject || '').slice(0, 100),
    time: Number(activity.time) || 0,
    showTime: String(activity.showTime || '').slice(0, 30),
    venue: String((activity.location && activity.location.name) || '').slice(0, 40),
    address: String((activity.location && activity.location.address) || '').slice(0, 80),
    status: status,
    counted: counted !== false,
    hosted: activity._openid === openid,
    updateTime: Date.now()
  }
  const res = await footprints.where({ _openid: openid, activityId: activity._id }).get()
  if (res.data && res.data.length) {
    await footprints.doc(res.data[0]._id).update({ data: data })
  } else {
    await footprints.add({ data: Object.assign({
      _openid: openid,
      activityId: activity._id,
      createTime: data.updateTime
    }, data) })
  }
}

async function removeFootprint(openid, activityId) {
  if (!openid || !activityId) return
  await ensureFootprints()
  const res = await footprints.where({ _openid: openid, activityId: activityId }).get()
  for (const doc of (res.data || [])) {
    await footprints.doc(doc._id).remove()
  }
}

// 创建人编辑活动后，把主题 / 时间 / 场地等派生字段同步到该活动的全部足迹快照。
// 足迹是快照，不会因编辑活动而重新生成；不更新会让「今年球局」按旧时间年份统计、
// 近期足迹显示旧标题 / 旧场地。只改展示字段，不动 status / counted / hosted 等个人参与状态。
async function syncFootprintFields(activityId, before, saved) {
  if (!activityId || !before || !saved) return
  const patch = {}
  const oldSubject = String(before.subject || '').slice(0, 100)
  const newSubject = String(saved.subject || '').slice(0, 100)
  if (oldSubject !== newSubject) patch.subject = newSubject
  const oldTime = Number(before.time) || 0
  const newTime = Number(saved.time) || 0
  if (oldTime !== newTime) patch.time = newTime
  const oldShowTime = String(before.showTime || '').slice(0, 30)
  const newShowTime = String(saved.showTime || '').slice(0, 30)
  if (oldShowTime !== newShowTime) patch.showTime = newShowTime
  const oldVenue = String((before.location && before.location.name) || '').slice(0, 40)
  const newVenue = String((saved.location && saved.location.name) || '').slice(0, 40)
  if (oldVenue !== newVenue) patch.venue = newVenue
  const oldAddress = String((before.location && before.location.address) || '').slice(0, 80)
  const newAddress = String((saved.location && saved.location.address) || '').slice(0, 80)
  if (oldAddress !== newAddress) patch.address = newAddress
  if (!Object.keys(patch).length) return
  patch.updateTime = Date.now()
  await ensureFootprints()
  await footprints.where({ activityId: activityId }).update({ data: patch })
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = function (d) { return d * Math.PI / 180 }
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2)
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

// 读取当前用户的「清空全部数据」时间戳；只用于过滤列表，不改动他人活动文档与他人足迹
async function getActivitiesClearedAt(openid) {
  if (!openid) return 0
  try {
    const res = await userSettings.where({ _openid: openid }).limit(50).get()
    let clearedAt = 0
    for (const doc of (res.data || [])) {
      const value = Number(doc.activitiesClearedAt) || 0
      if (value > clearedAt) clearedAt = value
    }
    return clearedAt
  } catch (e) {
    return 0
  }
}

// 列表只返回与自己相关的活动：我发布的 + 我报名或请假的；分批扫描后按页返回
async function listAction(openid, event) {
  const skip = Math.max(0, parseInt(event.skip, 10) || 0)
  const limit = Math.min(100, Math.max(1, parseInt(event.limit, 10) || 20))
  const clearedAt = await getActivitiesClearedAt(openid)
  const mine = []
  const batch = 100
  let scanSkip = 0
  for (let round = 0; round < 20; round++) {
    const res = await activities.orderBy('updateTime', 'desc').skip(scanSkip).limit(batch).get()
    const list = res.data || []
    if (!list.length) break
    list.forEach(function (act) {
      if (act._openid === openid) {
        mine.push(act)
        return
      }
      // 清空前已存在的他人活动不再出现在「近期活动」；后续被更新则会重新出现
      if (clearedAt && (Number(act.updateTime) || 0) < clearedAt) {
        return
      }
      const signUp = cleanMemberList(act.signUpList)
      const ask = cleanMemberList(act.askForLeaveList)
      if (signUp.some(function (m) { return m.openid === openid }) ||
          ask.some(function (m) { return m.openid === openid })) {
        mine.push(act)
      }
    })
    scanSkip += list.length
    if (list.length < batch) break
  }
  return ok({
    items: mine.slice(skip, skip + limit),
    hasMore: skip + limit < mine.length,
    total: mine.length
  })
}

// 附近页本质是同城活动，服务端硬上限 50km，更远的活动一律不返回
const MAX_NEARBY_KM = 50

// 附近页：返回他人创建的活动（排除自己发布的），云端按距离/时间筛选后按页返回
// 时间口径：只看未来——已开球（进行中 / 已结束）的活动一律不返回，时间选项是未来 N 天的上界
async function nearbyAction(openid, event) {
  const skip = Math.max(0, parseInt(event.skip, 10) || 0)
  const limit = Math.min(100, Math.max(1, parseInt(event.limit, 10) || 20))
  const now = Date.now()
  const requestedDistance = cleanNumber(event.distance, 0)
  const distance = requestedDistance > 0
    ? Math.min(requestedDistance, MAX_NEARBY_KM)
    : MAX_NEARBY_KM
  const intervalTime = cleanNumber(event.intervalTime, 0)
  const lat = cleanNumber(event.lat, 0)
  const lng = cleanNumber(event.lng, 0)
  const _ = db.command
  const list = []
  const batch = 100
  let scanSkip = 0
  for (let round = 0; round < 20; round++) {
    const res = await activities.where({ time: _.gte(now) })
      .orderBy('time', 'asc').skip(scanSkip).limit(batch).get()
    const page = res.data || []
    if (!page.length) break
    page.forEach(function (act) {
      if (act._openid === openid) return
      if (intervalTime > 0 && act.time - now > intervalTime) return
      const loc = act.location || {}
      const dist = haversineKm(lat, lng, cleanNumber(loc.latitude, 0), cleanNumber(loc.longitude, 0))
      if (distance > 0 && dist > distance) return
      // 附近页只展示摘要，按当前所需字段投影，不下发名单与任何身份数据
      list.push({
        _id: act._id,
        subject: act.subject,
        activityType: act.activityType || '',
        time: act.time,
        showTime: act.showTime,
        duration: act.duration,
        expectedCount: act.expectedCount,
        location: act.location,
        signUpCount: cleanMemberList(act.signUpList).length,
        distToLoc: dist.toFixed(2)
      })
    })
    scanSkip += page.length
    if (page.length < batch) break
  }
  return ok({
    items: list.slice(skip, skip + limit),
    hasMore: skip + limit < list.length,
    total: list.length
  })
}

// 找球场（2.0.4.1）：查询聚合场地库（用户选过的地图选点），按距离排序分页返回。
// 只回客观字段：名称 / 地址 / 坐标 / 距离；不返回 useCount、openid 或任何用户痕迹。
// 50km 服务端上限与旧 nearby 保持一致；keyword 选填，按名称 / 地址包含匹配。
async function venueSearchAction(openid, event) {
  const skip = Math.max(0, parseInt(event.skip, 10) || 0)
  const limit = Math.min(50, Math.max(1, parseInt(event.limit, 10) || 20))
  const lat = cleanNumber(event.lat, 0)
  const lng = cleanNumber(event.lng, 0)
  // distance=0 表示「全部距离」（不按距离过滤）；非 0 档位上限 50km
  const distance = Math.min(50, Math.max(0, cleanNumber(event.distance, 0)))
  const keyword = String(event.keyword || '').trim().slice(0, 20)
  await ensureVenues()
  const all = []
  for (let round = 0; round < 10; round++) {
    const res = await venues.orderBy('useCount', 'desc')
      .skip(round * 100).limit(100).get()
    const list = res.data || []
    if (!list.length) break
    all.push.apply(all, list)
    if (list.length < 100) break
  }
  const matched = []
  all.forEach(function (v) {
    if (!v || !v.name) return
    if (keyword && String(v.name).indexOf(keyword) === -1 && String(v.address || '').indexOf(keyword) === -1) return
    const dist = haversineKm(lat, lng, cleanNumber(v.latitude, 0), cleanNumber(v.longitude, 0))
    if (distance > 0 && dist > distance) return
    matched.push({
      _id: v._id,
      name: v.name,
      address: v.address || '',
      longitude: cleanNumber(v.longitude, 0),
      latitude: cleanNumber(v.latitude, 0),
      distToLoc: dist.toFixed(2)
    })
  })
  matched.sort(function (a, b) { return Number(a.distToLoc) - Number(b.distToLoc) })
  return ok({
    items: matched.slice(skip, skip + limit),
    hasMore: skip + limit < matched.length,
    total: matched.length
  })
}

// 名单脱敏：只保留展示名与「是否本人」标记，不下发任何 openid
function maskMemberList(list, openid) {
  return cleanMemberList(list).map(function (m) {
    return { content: m.content, close: m.close, mine: !!openid && m.openid === openid }
  })
}

function resolveMyStatus(signUpList, askForLeaveList) {
  if (signUpList.some(function (m) { return m.mine })) return 'signUp'
  return askForLeaveList.some(function (m) { return m.mine }) ? 'askForLeave' : ''
}

// 邀请页只读视图：公开展示活动信息与名单姓名，不下发 openid、referredOpenIds、订阅名单与版本号
function toInviteView(existing, openid) {
  const signUpList = maskMemberList(existing.signUpList, openid)
  const askForLeaveList = maskMemberList(existing.askForLeaveList, openid)
  return {
    _id: existing._id,
    subject: existing.subject,
    activityType: existing.activityType || '',
    time: existing.time,
    showTime: existing.showTime,
    duration: existing.duration,
    expectedCount: existing.expectedCount,
    location: existing.location,
    updateTime: existing.updateTime,
    signUpList: signUpList,
    askForLeaveList: askForLeaveList,
    myStatus: resolveMyStatus(signUpList, askForLeaveList),
    isPublisher: !!openid && existing._openid === openid
  }
}

// 写操作返回视图：非创建人与邀请页同样脱敏；创建人本就可通过 manage 读到完整文档，
// 因此额外回传 _openid、version 与完整名单（含他人 openid），保证保存后仍能继续管理成员
function toWriteView(existing, openid) {
  const view = toInviteView(existing, openid)
  if (view.isPublisher) {
    view._openid = existing._openid
    view.version = Number(existing.version) || 0
    view.signUpList = cleanMemberList(existing.signUpList)
    view.askForLeaveList = cleanMemberList(existing.askForLeaveList)
  }
  return view
}

// 邀请页按 id 读取活动：公开展示活动信息与名单姓名，但不下发 openid、订阅名单等身份数据
async function getAction(event, openid) {
  const id = String(event._id || '').trim()
  if (!id) return fail('缺少活动 ID')
  const existing = await getById(id)
  if (!existing) return fail('活动不存在')
  return ok(toInviteView(existing, openid))
}

// 编辑页管理视图：仅创建人可读取完整活动文档（含名单 openid 与 version），供增量保存与精确移除成员
async function manageAction(event, openid) {
  const id = String(event._id || '').trim()
  if (!id) return fail('缺少活动 ID')
  const existing = await getById(id)
  if (!existing) return fail('活动不存在')
  if (existing._openid !== openid) return fail('只有创建人可以管理活动')
  return ok(existing)
}

async function subscribeAction(event, openid) {
  const id = String(event._id || '').trim()
  if (!id) return fail('缺少活动 ID')
  const wantProgress = event.progress !== false
  const wantCancel = event.cancel !== false
  const result = await withActivityTransaction(id, function (existing) {
    if (isActivityLocked(existing, Date.now())) return fail('活动已开始或结束，不能订阅')
    const patch = {}
    if (wantProgress) {
      const list = Array.isArray(existing.subscribedForProgress) ? existing.subscribedForProgress.slice() : []
      if (list.indexOf(openid) === -1) list.push(openid)
      patch.subscribedForProgress = list
    }
    if (wantCancel) {
      const list = Array.isArray(existing.subscribedForCancel) ? existing.subscribedForCancel.slice() : []
      if (list.indexOf(openid) === -1) list.push(openid)
      patch.subscribedForCancel = list
    }
    return { patch: patch }
  })
  if (!result) return fail('活动不存在')
  if (result.ok === false) return result
  // 不回传订阅名单（含其他订阅者 openid）
  return ok({ _id: id })
}

// 事务内已原子消费订阅名额，这里只负责发送；单条失败不影响主业务
async function sendTargets(existing, kind, detail, targets) {
  if (!targets || !targets.length) return
  const isCancel = kind === 'cancel'

  const templateId = isCancel ? config.templates.cancel : config.templates.progress
  // 订阅消息取值（方案 B）：活动名称 =「类型 · 场地」，地点 = 地址，避免同一场地出现两次；
  // 旧活动无类型 / 类型非法时退化为场地名。thing 字段按码点截断，地址缺失引导去邀请页查看
  const venue = String((existing.location && existing.location.name) || '').trim() || '待定场地'
  const typeCode = cleanActivityType(existing.activityType)
  const typeLabel = typeCode ? String(config.activityTypeLabels[typeCode] || '') : ''
  const subject = sliceChars(typeLabel ? typeLabel + ' · ' + venue : venue, 17)
  const address = String((existing.location && existing.location.address) || '').trim()
  const position = address ? sliceChars(address, 20) : '地址详见邀请页'
  const showTime = String(existing.showTime || '')
  const page = isCancel
    ? '/pages/activity/activity'
    : '/pages/invite/invite?id=' + existing._id
  const data = isCancel
    ? {
        thing1: { value: subject },
        date2: { value: showTime },
        thing3: { value: position }
      }
    : {
        thing1: { value: subject },
        date2: { value: showTime },
        thing4: { value: String(detail || '').slice(0, 20) },
        number8: { value: cleanMemberList(existing.signUpList).length },
        thing5: { value: position }
      }

  for (const openid of targets) {
    try {
      await cloud.openapi.subscribeMessage.send({
        touser: openid,
        templateId: templateId,
        page: page,
        miniprogramState: config.miniprogramState,
        data: data
      })
    } catch (err) {
      console.warn('subscribeMessage.send failed:', openid, err && (err.errCode || err.message))
    }
  }
}

// 新建活动的名单身份校验：与 update 路径口径一致，条目只能代表本人
// 编辑页已取消代填，客户端只会提交自己那一条；这里防止构造请求写入他人报名
function sanitizeMemberListsForCreate(rawSignUp, rawAskForLeave, openid) {
  function pickSelf(list) {
    const cleaned = cleanMemberList(list)
    for (let i = 0; i < cleaned.length; i++) {
      const m = cleaned[i]
      if (m.openid && m.openid === openid && m.content) {
        return [{ openid: openid, content: m.content, close: true }]
      }
    }
    return []
  }
  const signUpList = pickSelf(rawSignUp)
  const askForLeaveList = signUpList.length ? [] : pickSelf(rawAskForLeave)
  return { signUpList: signUpList, askForLeaveList: askForLeaveList }
}

// 恢复 / 导入路径的名单清洗：备份恢复与本地活动上云是「把历史真实数据搬回云端」，
// 名单里的他人 openid 必须原样保留，否则恢复出来的活动只剩一个空壳，备份失去意义。
// 这里只做一致性收敛，不做身份裁剪：
//   同一 openid 在同一活动最多一条；报名与请假互斥（同时出现保留报名）；丢弃空展示名。
// 历史无 openid 的条目原样保留（创建人可管理），不补成创建人。
function sanitizeMemberListsForRestore(rawSignUp, rawAskForLeave) {
  function normalize(list) {
    const seen = {}
    const out = []
    cleanMemberList(list).forEach(function (m) {
      if (!m.content) return
      if (m.openid) {
        if (seen[m.openid]) return
        seen[m.openid] = true
      }
      out.push({ openid: m.openid, content: m.content, close: m.close })
    })
    return out
  }
  const signUpList = normalize(rawSignUp)
  const inSignUp = {}
  signUpList.forEach(function (m) { if (m.openid) inSignUp[m.openid] = true })
  const askForLeaveList = normalize(rawAskForLeave).filter(function (m) {
    return !m.openid || !inSignUp[m.openid]
  })
  return { signUpList: signUpList, askForLeaveList: askForLeaveList }
}

// 恢复路径保留备份里真实的邀请关系，只保证去重且包含创建人本人
function cleanReferredOpenIds(raw, openid) {
  const out = []
  function push(value) {
    const id = String(value || '').trim()
    if (!id || out.indexOf(id) !== -1) return
    out.push(id)
  }
  if (Array.isArray(raw)) raw.forEach(push)
  push(openid)
  return out
}

const SUBJECT_MAX = 100

// restore 为 true 表示「恢复历史数据」：名单与邀请关系原样保留；
// 否则按新建活动处理，名单只保留本人条目
function buildRecord(event, openid, options) {
  const restore = !!(options && options.restore)
  const subject = String(event.subject || '').trim()
  const time = cleanNumber(event.time, 0)
  if (!subject || subject.length > SUBJECT_MAX || !time) return null
  const members = restore
    ? sanitizeMemberListsForRestore(event.signUpList, event.askForLeaveList)
    : sanitizeMemberListsForCreate(event.signUpList, event.askForLeaveList, openid)
  const record = {
    _openid: openid,
    subject: subject,
    activityType: cleanActivityType(event.activityType),
    time: time,
    showTime: String(event.showTime || '').slice(0, 30),
    duration: String(event.duration || '120').slice(0, 8),
    expectedCount: cleanCount(event.expectedCount),
    location: cleanLocation(event.location),
    signUpList: members.signUpList,
    askForLeaveList: members.askForLeaveList,
    referredOpenIds: restore ? cleanReferredOpenIds(event.referredOpenIds, openid) : [openid],
    // 订阅名单属于一次性授权，恢复时不还原，避免凭旧授权给用户发通知
    subscribedForProgress: [],
    subscribedForCancel: [],
    version: 1,
    updateTime: Date.now()
  }
  return record
}

async function createAction(event, openid) {
  const rawSubject = String(event.subject || '').trim()
  if (rawSubject.length > SUBJECT_MAX) return fail('活动标题不能超过 100 字')
  const rawType = String(event.activityType || '').trim()
  if (rawType && !cleanActivityType(rawType)) return fail('活动类型不正确')
  const record = buildRecord(event, openid)
  if (!record) return fail(!rawSubject ? '请填写活动标题' : '请选择活动时间')
  const res = await activities.add({ data: record })
  const saved = Object.assign({ _id: res._id }, record)
  const joined = cleanMemberList(saved.signUpList).some(function (m) { return m.openid === openid })
  await upsertFootprint(openid, saved, joined ? '已报名' : '我发起', joined)
  try {
    await upsertVenue(saved.location)
  } catch (err) {
    console.warn('upsert venue failed:', err && (err.errCode || err.message))
  }
  return ok(toWriteView(saved, openid))
}

// 没有云端 _id 的条目（本地活动）无法靠 _id 判重：按「创建人 + 主题 + 开球时间」查重。
// 保证同一份备份重复导入、或上次导入成功但响应丢失后重试时幂等，不会产生重复活动。
async function findSameSignature(openid, record) {
  try {
    const res = await activities
      .where({ _openid: openid, subject: record.subject, time: record.time })
      .limit(1)
      .get()
    const list = (res && res.data) || []
    return list.length ? list[0] : null
  } catch (err) {
    // 查重失败不阻断恢复：宁可重复一次，也不让用户的数据恢复不出来
    console.warn('restore signature lookup failed:', err && (err.errCode || err.message))
    return null
  }
}

// 批量恢复 / 导入：一次云函数调用写入多场，避免逐条调用的网络往返开销。
// 走恢复语义：名单里的他人报名原样保留；云端已存在同 _id 的活动跳过，绝不重复创建。
async function importBatchAction(event, openid) {
  const items = Array.isArray(event.items) ? event.items.slice(0, 50) : []
  const created = []
  const skipped = []
  for (const item of items) {
    const record = buildRecord(item, openid, { restore: true })
    if (!record) continue
    // 保留原云端 _id：他人在该活动下的足迹快照与分享链接才不会指向一个已消失的活动；
    // 本地活动（local_act_）没有云端 ID，交给云端分配
    const keepId = String(item._id || '').trim()
    const useId = keepId && keepId.indexOf('local_act_') !== 0 ? keepId : ''
    if (!useId) {
      // 本地活动没有云端 ID，永远不会撞「同 _id 已存在」的保护，只能靠内容签名判重
      const same = await findSameSignature(openid, record)
      if (same) {
        skipped.push(keepId || String(same._id || ''))
        continue
      }
    }
    let res = null
    if (useId) {
      try {
        res = await activities.add({ data: Object.assign({ _id: useId }, record) })
      } catch (err) {
        let exists = false
        try {
          exists = !!(await getById(useId))
        } catch (e) {
          exists = false
        }
        if (exists) {
          skipped.push(useId)
          continue
        }
        console.warn('restore with original id failed, fallback to new id:', useId, err && (err.errCode || err.message))
        res = null
      }
    }
    if (!res) res = await activities.add({ data: record })
    const saved = Object.assign({ _id: res._id }, record)
    // 只写调用者自己的足迹快照；他人足迹属于他人数据，恢复时不由创建人代写
    const joined = cleanMemberList(saved.signUpList).some(function (m) { return m.openid === openid })
    await upsertFootprint(openid, saved, joined ? '已报名' : '我发起', joined)
    try {
      await upsertVenue(saved.location)
    } catch (err) {
      console.warn('upsert venue failed:', err && (err.errCode || err.message))
    }
    created.push(toWriteView(saved, openid))
  }
  return ok({ created: created, skipped: skipped })
}

// 保存活动：非名单字段按表单应用，名单只接受增量 ops 并在云端最新名单上重放，绝不整份覆盖
async function updateAction(event, openid) {
  const id = String(event._id || '')
  if (!id) return fail('缺少活动 ID')
  const baseVersion = cleanNumber(event.baseVersion, 0)
  const memberOps = Array.isArray(event.memberOps) ? event.memberOps : []
  const result = await withActivityTransaction(id, function (existing) {
    if (existing._openid !== openid) return fail('只有创建人可以修改活动')
    if (isActivityLocked(existing, Date.now())) return fail('活动已开始或结束，不能修改')
    const currentVersion = Number(existing.version) || 0
    if (baseVersion > currentVersion) return fail('活动版本异常，请刷新后重试')

    const patch = { updateTime: Date.now() }
    let locationChanged = false
    if (event.subject !== undefined) {
      const subject = String(event.subject || '').trim()
      if (!subject) return fail('请填写活动标题')
      if (subject.length > SUBJECT_MAX) return fail('活动标题不能超过 100 字')
      patch.subject = subject
    }
    if (event.activityType !== undefined) {
      const rawType = String(event.activityType || '').trim()
      if (rawType && !cleanActivityType(rawType)) return fail('活动类型不正确')
      patch.activityType = cleanActivityType(rawType)
    }
    if (event.time !== undefined) {
      const time = cleanNumber(event.time, 0)
      if (!time) return fail('请选择活动时间')
      patch.time = time
    }
    if (event.showTime !== undefined) patch.showTime = String(event.showTime || '').slice(0, 30)
    if (event.duration !== undefined) patch.duration = String(event.duration || '120').slice(0, 8)
    if (event.expectedCount !== undefined) patch.expectedCount = cleanCount(event.expectedCount)
    if (event.location !== undefined) {
      const nextLocation = cleanLocation(event.location)
      if (!sameLocation(nextLocation, cleanLocation(existing.location))) {
        patch.location = nextLocation
        locationChanged = true
      }
    }
    if (memberOps.length) {
      const merged = applyMemberOps(existing, memberOps, openid)
      if (!merged) return fail('名单操作失败')
      if (merged.ok === false) return merged
      patch.signUpList = merged.signUpList
      patch.askForLeaveList = merged.askForLeaveList
    }
    return { patch: patch, saved: Object.assign({}, existing, patch), beforeSignUp: cleanMemberList(existing.signUpList), before: existing, locationChanged: locationChanged }
  })
  if (!result) return fail('活动不存在')
  if (result.ok === false) return result
  // 增量名单操作同步足迹快照：新增报名写快照，移除/改请假删快照，与 signUp / removeMember 口径一致
  // 足迹为派生快照，同步失败只记日志，不影响已提交的活动保存结果
  if (memberOps.length && result.beforeSignUp) {
    try {
      const afterSignUp = cleanMemberList(result.saved.signUpList)
      const beforeIds = result.beforeSignUp.map(function (m) { return m.openid }).filter(Boolean)
      const afterIds = afterSignUp.map(function (m) { return m.openid }).filter(Boolean)
      for (const oid of afterIds) {
        if (beforeIds.indexOf(oid) === -1) await upsertFootprint(oid, result.saved, '已报名', true)
      }
      for (const oid of beforeIds) {
        if (afterIds.indexOf(oid) === -1) await removeFootprint(oid, id)
      }
    } catch (err) {
      console.warn('sync footprints after update failed:', id, err && (err.errCode || err.message))
    }
  }
  // 编辑活动时间 / 主题 / 场地后，已存在的足迹快照不会重新生成，这里统一刷新其派生字段
  try {
    await syncFootprintFields(id, result.before, result.saved)
  } catch (err) {
    console.warn('sync footprint fields failed:', id, err && (err.errCode || err.message))
  }
  // 仅当本次保存确实修改了场地时，才聚合进找球场库（避免编辑时间等字段时 useCount 虚高）
  if (result.locationChanged) {
    try {
      await upsertVenue(result.saved.location)
    } catch (err) {
      console.warn('upsert venue failed:', err && (err.errCode || err.message))
    }
  }
  return ok(toWriteView(result.saved, openid))
}

async function removeAction(event, openid) {
  const id = String(event._id || '')
  if (!id) return fail('缺少活动 ID')
  const result = await withActivityTransaction(id, function (existing) {
    if (existing._openid !== openid) return fail('只有创建人可以删除活动')
    // 只有未开球的活动才通知订阅者；已开球 / 已结束的活动删除时静默，
    // 避免「清理已结束活动」给历史订阅者误发「活动取消」
    const started = isActivityLocked(existing, Date.now())
    const consume = started ? null : consumeSubscription(existing, 'cancel', null)
    const patch = consume ? consume.patch : null
    return Object.assign({ remove: true, patch: patch, existing: existing, targets: consume ? consume.targets : [] })
  })
  if (!result) return fail('活动不存在')
  if (result.ok === false) return result
  await sendTargets(result.existing, 'cancel', '', result.targets)
  // 删除自己发布的活动时一并清掉自己的足迹快照；他人参与者的足迹保留（活动删除不影响他人历史）
  try {
    await removeFootprint(openid, id)
  } catch (err) {
    console.warn('remove own footprint failed:', id, err && (err.errCode || err.message))
  }
  return ok({ _id: id })
}

async function memberAction(event, openid, targetField) {
  const id = String(event._id || '')
  if (!id) return fail('缺少活动 ID')
  const content = sliceChars(String(event.content || '').trim(), 20)
  if (!content) return fail('请填写昵称')

  const result = await withActivityTransaction(id, function (existing) {
    if (isActivityLocked(existing, Date.now())) return fail('活动已开始或结束，不能报名或请假')
    const otherField = targetField === 'signUpList' ? 'askForLeaveList' : 'signUpList'
    const otherList = cleanMemberList(existing[otherField]).filter(function (m) {
      return m.openid !== openid
    })
    const targetList = cleanMemberList(existing[targetField]).filter(function (m) {
      return m.openid !== openid
    })
    targetList.push({ openid: openid, content: content, close: true })

    const referred = Array.isArray(existing.referredOpenIds) ? existing.referredOpenIds.slice() : []
    if (referred.indexOf(openid) === -1) referred.push(openid)

    const patch = {
      signUpList: targetField === 'signUpList' ? targetList : otherList,
      askForLeaveList: targetField === 'askForLeaveList' ? targetList : otherList,
      referredOpenIds: referred,
      updateTime: Date.now()
    }
    const saved = Object.assign({}, existing, patch)
    const consume = consumeSubscription(saved, 'progress', openid)
    if (consume) Object.assign(patch, consume.patch)
    return { patch: patch, saved: saved, targets: consume ? consume.targets : [] }
  })
  if (!result) return fail('活动不存在')
  if (result.ok === false) return result
  const saved = result.saved
  // 请假视为未参与：不生成足迹快照，并从已有足迹中移除
  if (targetField === 'signUpList') {
    await upsertFootprint(openid, saved, '已报名', true)
  } else {
    await removeFootprint(openid, id)
  }
  await sendTargets(saved, 'progress', (targetField === 'signUpList' ? '报名' : '请假') + '：' + content, result.targets)
  return ok(toWriteView(saved, openid))
}

// 修改自己的名字：只改本人那一条的展示名，不改变报名/请假归属，也不影响他人条目
async function renameAction(event, openid) {
  const id = String(event._id || '')
  const content = sliceChars(String(event.content || '').trim(), 20)
  if (!id) return fail('缺少活动 ID')
  if (!content) return fail('请填写昵称')

  const result = await withActivityTransaction(id, function (existing) {
    if (isActivityLocked(existing, Date.now())) return fail('活动已开始或结束，不能修改')
    const signUpList = cleanMemberList(existing.signUpList)
    const askForLeaveList = cleanMemberList(existing.askForLeaveList)
    let found = false
    ;[signUpList, askForLeaveList].forEach(function (list) {
      for (let i = 0; i < list.length; i++) {
        if (list[i].openid && list[i].openid === openid) {
          list[i].content = content
          found = true
        }
      }
    })
    if (!found) return fail('你还没有报名或请假')
    const patch = {
      signUpList: signUpList,
      askForLeaveList: askForLeaveList,
      updateTime: Date.now()
    }
    return { patch: patch, saved: Object.assign({}, existing, patch) }
  })
  if (!result) return fail('活动不存在')
  if (result.ok === false) return result
  return ok(toWriteView(result.saved, openid))
}

// 移除成员：只删一条，权限为「本人退出」或「创建人管理」
// 取消代填后同一 openid 在一个名单里只有一条；历史数据可能残留同 openid 多条或无 openid 条目，
// 这两种情况都只删匹配到的第一条，避免误删其他条目
async function removeMemberAction(event, openid) {
  const id = String(event._id || '')
  const targetOpenId = String(event.targetOpenId || '')
  const targetContent = String(event.targetContent || '').trim()
  if (!id || (!targetOpenId && !targetContent)) return fail('缺少活动 ID 或成员标识')

  const result = await withActivityTransaction(id, function (existing) {
    if (isActivityLocked(existing, Date.now())) return fail('活动已开始或结束，不能移除成员')
    const isPublisher = existing._openid === openid

    function findTargetIndex(list) {
      for (let i = 0; i < list.length; i++) {
        const m = list[i]
        if (targetOpenId) {
          if (m.openid !== targetOpenId) continue
          if (targetContent && m.content !== targetContent) continue
          return i
        }
        // 历史导入记录没有 openid，只能按姓名匹配
        if (!m.openid && m.content === targetContent) return i
      }
      return -1
    }

    const signUpList = cleanMemberList(existing.signUpList)
    const askForLeaveList = cleanMemberList(existing.askForLeaveList)
    const suIdx = findTargetIndex(signUpList)
    const aflIdx = findTargetIndex(askForLeaveList)
    const list = suIdx !== -1 ? signUpList : askForLeaveList
    const idx = suIdx !== -1 ? suIdx : aflIdx
    if (idx === -1) return fail('该成员已不在名单中')

    const member = list[idx]
    if (member.openid) {
      if (!isPublisher && member.openid !== openid) return fail('只有创建人或本人可以移除该成员')
    } else if (!isPublisher) {
      return fail('只有创建人可以移除该成员')
    }
    const removedOpenId = member.openid
    list.splice(idx, 1)

    const patch = {
      signUpList: signUpList,
      askForLeaveList: askForLeaveList,
      updateTime: Date.now()
    }
    return {
      patch: patch,
      saved: Object.assign({}, existing, patch),
      removedOpenId: removedOpenId
    }
  })
  if (!result) return fail('活动不存在')
  if (result.ok === false) return result
  // 只有带身份的条目才有足迹快照；历史无 openid 条目不产生足迹
  if (result.removedOpenId) await removeFootprint(result.removedOpenId, id)
  return ok(toWriteView(result.saved, openid))
}

// 批量删除自己发布的活动：一次调用删多场，通知口径与单条删除 removeAction 一致——
// 只有未开球的活动才消费 subscribedForCancel 并给订阅者发「活动取消」，已开球 / 已结束静默。
// 只删 _openid === openid 的活动，他人活动一律跳过；返回实际删除的 id 列表
async function removeBatchAction(event, openid) {
  const ids = Array.isArray(event.ids)
    ? event.ids.map(function (id) { return String(id || '').trim() }).filter(Boolean).slice(0, 200)
    : []
  if (!ids.length) return fail('缺少活动 ID')

  const removed = []
  const failed = []
  const notices = []
  for (const id of ids) {
    try {
      // 与单条删除保持一致：在事务内读-删活动并消费取消通知名额，避免并发订阅/删除丢通知
      const result = await withActivityTransaction(id, function (existing) {
        if (existing._openid !== openid) return fail('只有创建人可以删除活动')
        const started = isActivityLocked(existing, Date.now())
        const consume = started ? null : consumeSubscription(existing, 'cancel', null)
        return {
          remove: true,
          existing: existing,
          targets: consume ? consume.targets : []
        }
      })
      if (!result) {
        // 已被删除：视为已清理，前端无需再处理
        removed.push(id)
        continue
      }
      if (result.ok === false) {
        failed.push(id)
        continue
      }
      removed.push(id)
      if (result.targets && result.targets.length) {
        notices.push({ existing: result.existing, targets: result.targets })
      }
      try {
        await removeFootprint(openid, id)
      } catch (err) {
        console.warn('remove own footprint failed:', id, err && (err.errCode || err.message))
      }
    } catch (err) {
      console.warn('remove activity failed:', id, err && (err.errCode || err.message))
      failed.push(id)
    }
  }
  // 全部删除完成后再统一发通知；sendTargets 内部单条失败只记日志，不影响删除结果
  for (const notice of notices) {
    try {
      await sendTargets(notice.existing, 'cancel', '', notice.targets)
    } catch (err) {
      console.warn('send cancel notice failed:', err && (err.errCode || err.message))
    }
  }
  return ok({ removed: removed, failed: failed })
}

// 清空当前用户创建的云端活动与自己的足迹；不改他人活动文档与他人足迹
async function clearMineAction(openid) {
  let deleted = 0
  for (let round = 0; round < 30; round++) {
    const res = await activities.where({ _openid: openid }).limit(100).get()
    const list = res.data || []
    if (!list.length) break
    for (const act of list) {
      await activities.doc(act._id).remove()
      deleted++
    }
    if (list.length < 100) break
  }
  await ensureFootprints()
  let clearedFootprints = 0
  for (let round = 0; round < 30; round++) {
    const res = await footprints.where({ _openid: openid }).limit(100).get()
    const list = res.data || []
    if (!list.length) break
    for (const fp of list) {
      await footprints.doc(fp._id).remove()
      clearedFootprints++
    }
    if (list.length < 100) break
  }
  return ok({ deleted: deleted, clearedFootprints: clearedFootprints })
}

async function footprintAction(openid) {
  await ensureFootprints()
  const all = []
  for (let round = 0; round < 10; round++) {
    const res = await footprints.where({ _openid: openid })
      .orderBy('time', 'desc').skip(round * 100).limit(100).get()
    const list = res.data || []
    if (!list.length) break
    all.push.apply(all, list)
    if (list.length < 100) break
  }
  // 请假不再视为参与历史：兼容清理历史遗留的「请假」快照，统计与列表均不计入
  const legacyLeave = all.filter(function (fp) { return fp.status === '请假' })
  for (const fp of legacyLeave) {
    try { await footprints.doc(fp._id).remove() } catch (e) {}
  }
  const valid = all.filter(function (fp) { return fp.status !== '请假' })
  await backfillFootprintAddresses(openid, valid)

  const now = Date.now()
  const year = beijingYear(now)
  let totalJoined = 0
  let yearJoined = 0
  let hosted = 0
  const venues = {}

  valid.forEach(function (fp) {
    if (fp.hosted) hosted++
    if (!fp.counted) return
    if (fp.status === '已报名') {
      totalJoined++
      if (fp.time && beijingYear(fp.time) === year) yearJoined++
      if (fp.venue) venues[fp.venue] = true
    }
  })

  const records = valid.slice(0, 20).map(function (fp) {
    return {
      _id: fp.activityId || fp._id,
      subject: fp.subject || '',
      showTime: fp.showTime || '',
      time: fp.time || 0,
      venue: fp.venue || '',
      address: fp.address || '',
      status: fp.status || '我发起',
      expired: !!(fp.time && fp.time <= now)
    }
  })

  // 我发布的活动及其收到的报名/请假人次，基于云端权威数据
  let published = 0
  let receivedSignUps = 0
  let receivedLeaves = 0
  for (let round = 0; round < 20; round++) {
    const res = await activities.where({ _openid: openid }).skip(round * 100).limit(100).get()
    const list = res.data || []
    if (!list.length) break
    list.forEach(function (act) {
      published++
      receivedSignUps += cleanMemberList(act.signUpList).length
      receivedLeaves += cleanMemberList(act.askForLeaveList).length
    })
    if (list.length < 100) break
  }

  return ok({
    totalJoined: totalJoined,
    yearJoined: yearJoined,
    totalLeave: 0,
    venueCount: Object.keys(venues).length,
    hosted: hosted,
    published: published,
    receivedSignUps: receivedSignUps,
    receivedLeaves: receivedLeaves,
    records: records
  })
}

// 一次性把现存活动中的个人参与历史回填到 footprints 集合
async function backfillFootprintsAction(openid) {
  let filled = 0
  for (let round = 0; round < 20; round++) {
    const res = await activities.orderBy('time', 'desc').skip(round * 100).limit(100).get()
    const list = res.data || []
    if (!list.length) break
    for (const act of list) {
      const joined = cleanMemberList(act.signUpList).some(function (m) { return m.openid === openid })
      const hosted = act._openid === openid
      if (!joined && !hosted) continue
      await upsertFootprint(openid, act, joined ? '已报名' : '我发起', joined)
      filled++
    }
    if (list.length < 100) break
  }
  return ok({ filled: filled })
}

exports.main = async (event, context) => {
  const wxContext = cloud.getWXContext()
  const openid = wxContext.OPENID
  const action = String(event.action || '')
  // 所有操作（含邀请页按 id 读取）均需微信身份；邀请页返回脱敏后的活动视图
  if (!openid) return fail('无法获取用户身份')

  try {
    switch (action) {
      case 'list':
        return await listAction(openid, event)
      case 'nearby':
        return await nearbyAction(openid, event)
      case 'venueSearch':
        return await venueSearchAction(openid, event)
      case 'backfillFootprints':
        return await backfillFootprintsAction(openid)
      case 'get':
        return await getAction(event, openid)
      case 'manage':
        return await manageAction(event, openid)
      case 'subscribe':
        return await subscribeAction(event, openid)
      case 'create':
        return await createAction(event, openid)
      case 'importBatch':
        return await importBatchAction(event, openid)
      case 'update':
        return await updateAction(event, openid)
      case 'remove':
        return await removeAction(event, openid)
      case 'removeBatch':
        return await removeBatchAction(event, openid)
      case 'signUp':
        return await memberAction(event, openid, 'signUpList')
      case 'askForLeave':
        return await memberAction(event, openid, 'askForLeaveList')
      case 'removeMember':
        return await removeMemberAction(event, openid)
      case 'rename':
        return await renameAction(event, openid)
      case 'myFootprint':
        return await footprintAction(openid)
      case 'clearMine':
        return await clearMineAction(openid)
      default:
        return fail('未知操作：' + action)
    }
  } catch (err) {
    console.error('activities cloud function error:', action, err)
    return fail(err && err.message ? err.message : String(err))
  }
}
