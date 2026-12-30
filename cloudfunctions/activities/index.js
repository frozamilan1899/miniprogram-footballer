// 活动数据云函数：所有读写经服务端校验 OPENID，客户端集合权限为 ADMINWRITE
const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

const db = cloud.database()
const activities = db.collection('activities')
const footprints = db.collection('footprints')
const userSettings = db.collection('userSettings')
const config = require('./config.js')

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

function cleanMemberList(list) {
  if (!Array.isArray(list)) return []
  return list.map(function (item) {
    return {
      openid: item && item.openid ? String(item.openid) : '',
      content: String((item && item.content) || '').trim().slice(0, 20),
      close: !!(item && item.close)
    }
  })
}

async function getById(id) {
  const res = await activities.doc(id).get()
  return res.data
}

let footprintsReady = false
async function ensureFootprints() {
  if (footprintsReady) return
  try {
    await db.createCollection('footprints')
  } catch (e) {}
  footprintsReady = true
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

// 附近页：返回他人创建的活动（排除自己发布的），云端按距离/时间筛选后按页返回
async function nearbyAction(openid, event) {
  const skip = Math.max(0, parseInt(event.skip, 10) || 0)
  const limit = Math.min(100, Math.max(1, parseInt(event.limit, 10) || 20))
  const now = Date.now()
  const threeDaysAgo = now - 3 * 24 * 60 * 60 * 1000
  const distance = cleanNumber(event.distance, 0)
  const intervalTime = cleanNumber(event.intervalTime, 0)
  const lat = cleanNumber(event.lat, 0)
  const lng = cleanNumber(event.lng, 0)
  const _ = db.command
  const list = []
  const batch = 100
  let scanSkip = 0
  for (let round = 0; round < 20; round++) {
    const res = await activities.where({ time: _.gte(threeDaysAgo) })
      .orderBy('time', 'asc').skip(scanSkip).limit(batch).get()
    const page = res.data || []
    if (!page.length) break
    page.forEach(function (act) {
      if (act._openid === openid) return
      if (intervalTime > 0 && act.time - now > intervalTime) return
      const loc = act.location || {}
      const dist = haversineKm(lat, lng, cleanNumber(loc.latitude, 0), cleanNumber(loc.longitude, 0))
      if (distance > 0 && dist > distance) return
      act.distToLoc = dist.toFixed(2)
      list.push(act)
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

async function getAction(event) {
  const id = String(event._id || '').trim()
  if (!id) return fail('缺少活动 ID')
  const existing = await getById(id)
  if (!existing) return fail('活动不存在')
  return ok(existing)
}

async function subscribeAction(event, openid) {
  const id = String(event._id || '').trim()
  if (!id) return fail('缺少活动 ID')
  const existing = await getById(id)
  if (!existing) return fail('活动不存在')
  if (existing.time && existing.time <= Date.now()) return fail('活动已结束，不能订阅')

  const patch = {}
  const wantProgress = event.progress !== false
  const wantCancel = event.cancel !== false
  if (wantProgress) {
    const list = Array.isArray(existing.subscribedForProgress) ? existing.subscribedForProgress : []
    if (list.indexOf(openid) === -1) list.push(openid)
    patch.subscribedForProgress = list
  }
  if (wantCancel) {
    const list = Array.isArray(existing.subscribedForCancel) ? existing.subscribedForCancel : []
    if (list.indexOf(openid) === -1) list.push(openid)
    patch.subscribedForCancel = list
  }
  await activities.doc(id).update({ data: patch })
  return ok(patch)
}

// 一次授权只下发一条通知；按模板分别消费订阅次数，失败不影响主业务
async function sendNotifications(existing, kind, detail, excludeOpenid) {
  const isCancel = kind === 'cancel'
  const field = isCancel ? 'subscribedForCancel' : 'subscribedForProgress'
  // 兼容旧字段：历史 subscribedOpenIds 视为同时订阅了两类通知
  let subs = Array.isArray(existing[field]) ? existing[field] : null
  if (!subs && Array.isArray(existing.subscribedOpenIds)) subs = existing.subscribedOpenIds
  subs = subs || []
  const targets = subs.filter(function (o) { return o && o !== excludeOpenid })
  if (!targets.length) return

  // 只消费实际收到通知的人；操作者本人若之前订阅过，保留其次数
  const remain = subs.filter(function (o) { return o && o === excludeOpenid })
  const patch = {}
  patch[field] = remain
  await activities.doc(existing._id).update({ data: patch })

  const templateId = isCancel ? config.templates.cancel : config.templates.progress
  const subject = String(existing.subject || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 17)
  const position = String((existing.location && existing.location.name) || '待定场地').slice(0, 17)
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

const SUBJECT_MAX = 100

function buildRecord(event, openid) {
  const subject = String(event.subject || '').trim()
  const time = cleanNumber(event.time, 0)
  if (!subject || subject.length > SUBJECT_MAX || !time) return null
  const record = {
    _openid: openid,
    subject: subject,
    time: time,
    showTime: String(event.showTime || '').slice(0, 30),
    duration: String(event.duration || '120').slice(0, 8),
    expectedCount: cleanCount(event.expectedCount),
    location: cleanLocation(event.location),
    signUpList: cleanMemberList(event.signUpList).map(function (m) {
      if (!m.openid) m.openid = openid
      return m
    }),
    askForLeaveList: cleanMemberList(event.askForLeaveList).map(function (m) {
      if (!m.openid) m.openid = openid
      return m
    }),
    referredOpenIds: [openid],
    subscribedForProgress: [],
    subscribedForCancel: [],
    updateTime: Date.now()
  }
  return record
}

async function createAction(event, openid) {
  const rawSubject = String(event.subject || '').trim()
  if (rawSubject.length > SUBJECT_MAX) return fail('活动主题不能超过 100 字')
  const record = buildRecord(event, openid)
  if (!record) return fail(!rawSubject ? '请填写活动主题' : '请选择活动时间')
  const res = await activities.add({ data: record })
  const saved = Object.assign({ _id: res._id }, record)
  const joined = cleanMemberList(saved.signUpList).some(function (m) { return m.openid === openid })
  await upsertFootprint(openid, saved, joined ? '已报名' : '我发起', joined)
  return ok(saved)
}

// 批量导入本地活动：一次云函数调用写入多场，避免逐条调用的网络往返开销
async function importBatchAction(event, openid) {
  const items = Array.isArray(event.items) ? event.items.slice(0, 50) : []
  const created = []
  for (const item of items) {
    const record = buildRecord(item, openid)
    if (!record) continue
    const res = await activities.add({ data: record })
    const saved = Object.assign({ _id: res._id }, record)
    const joined = cleanMemberList(saved.signUpList).some(function (m) { return m.openid === openid })
    await upsertFootprint(openid, saved, joined ? '已报名' : '我发起', joined)
    created.push(saved)
  }
  return ok({ created: created })
}

async function updateAction(event, openid) {
  const id = String(event._id || '')
  if (!id) return fail('缺少活动 ID')
  const existing = await getById(id)
  if (!existing) return fail('活动不存在')
  if (existing._openid !== openid) return fail('只有发布者可以修改活动')
  if (existing.time && existing.time <= Date.now()) return fail('活动已结束，不能修改')

  const patch = { updateTime: Date.now() }
  if (event.subject !== undefined) {
    const subject = String(event.subject || '').trim()
    if (!subject) return fail('请填写活动主题')
    if (subject.length > SUBJECT_MAX) return fail('活动主题不能超过 100 字')
    patch.subject = subject
  }
  if (event.time !== undefined) {
    const time = cleanNumber(event.time, 0)
    if (!time) return fail('请选择活动时间')
    patch.time = time
  }
  if (event.showTime !== undefined) patch.showTime = String(event.showTime || '').slice(0, 30)
  if (event.duration !== undefined) patch.duration = String(event.duration || '120').slice(0, 8)
  if (event.expectedCount !== undefined) patch.expectedCount = cleanCount(event.expectedCount)
  if (event.location !== undefined) patch.location = cleanLocation(event.location)
  if (event.signUpList !== undefined) patch.signUpList = cleanMemberList(event.signUpList)
  if (event.askForLeaveList !== undefined) patch.askForLeaveList = cleanMemberList(event.askForLeaveList)

  await activities.doc(id).update({ data: patch })
  return ok(Object.assign({}, existing, patch))
}

async function removeAction(event, openid) {
  const id = String(event._id || '')
  if (!id) return fail('缺少活动 ID')
  const existing = await getById(id)
  if (!existing) return fail('活动不存在')
  if (existing._openid !== openid) return fail('只有发布者可以删除活动')
  await sendNotifications(existing, 'cancel', '', null)
  await activities.doc(id).remove()
  return ok({ _id: id })
}

async function memberAction(event, openid, targetField) {
  const id = String(event._id || '')
  if (!id) return fail('缺少活动 ID')
  const existing = await getById(id)
  if (!existing) return fail('活动不存在')
  if (existing.time && existing.time <= Date.now()) return fail('活动已结束，不能报名或请假')

  const otherField = targetField === 'signUpList' ? 'askForLeaveList' : 'signUpList'
  const otherList = cleanMemberList(existing[otherField]).filter(function (m) {
    return m.openid !== openid
  })
  const targetList = cleanMemberList(existing[targetField]).filter(function (m) {
    return m.openid !== openid
  })
  const content = String(event.content || '').trim().slice(0, 20)
  if (!content) return fail('请填写姓名')
  targetList.push({ openid: openid, content: content, close: true })

  const referred = Array.isArray(existing.referredOpenIds) ? existing.referredOpenIds : []
  if (referred.indexOf(openid) === -1) referred.push(openid)

  const patch = {
    signUpList: targetField === 'signUpList' ? targetList : otherList,
    askForLeaveList: targetField === 'askForLeaveList' ? targetList : otherList,
    referredOpenIds: referred,
    updateTime: Date.now()
  }
  await activities.doc(id).update({ data: patch })
  const saved = Object.assign({}, existing, patch)
  await upsertFootprint(openid, saved, targetField === 'signUpList' ? '已报名' : '请假', true)
  await sendNotifications(saved, 'progress', (targetField === 'signUpList' ? '报名' : '请假') + '：' + content, openid)
  return ok(saved)
}

async function removeMemberAction(event, openid) {
  const id = String(event._id || '')
  const targetOpenId = String(event.targetOpenId || '')
  const targetContent = String(event.targetContent || '').trim()
  if (!id || (!targetOpenId && !targetContent)) return fail('缺少活动 ID 或成员标识')
  const existing = await getById(id)
  if (!existing) return fail('活动不存在')
  const isPublisher = existing._openid === openid
  if (targetOpenId) {
    if (!isPublisher && targetOpenId !== openid) return fail('只有发布者或本人可以移除该成员')
  } else if (!isPublisher) {
    // 历史导入记录没有 openid，只有发布者能按姓名移除
    return fail('只有发布者可以移除该成员')
  }
  const signUpList = cleanMemberList(existing.signUpList).filter(function (m) {
    return targetOpenId ? m.openid !== targetOpenId : m.content !== targetContent
  })
  const askForLeaveList = cleanMemberList(existing.askForLeaveList).filter(function (m) {
    return targetOpenId ? m.openid !== targetOpenId : m.content !== targetContent
  })
  const patch = {
    signUpList: signUpList,
    askForLeaveList: askForLeaveList,
    updateTime: Date.now()
  }
  await activities.doc(id).update({ data: patch })
  if (targetOpenId) await removeFootprint(targetOpenId, id)
  return ok(Object.assign({}, existing, patch))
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
  const now = Date.now()
  const year = new Date(now).getFullYear()
  let totalJoined = 0
  let yearJoined = 0
  let totalLeave = 0
  let hosted = 0
  const venues = {}

  all.forEach(function (fp) {
    if (fp.hosted) hosted++
    if (!fp.counted) return
    if (fp.status === '已报名') {
      totalJoined++
      if (fp.time && new Date(fp.time).getFullYear() === year) yearJoined++
      if (fp.venue) venues[fp.venue] = true
    } else if (fp.status === '请假') {
      totalLeave++
    }
  })

  const records = all.slice(0, 20).map(function (fp) {
    return {
      _id: fp.activityId || fp._id,
      subject: fp.subject || '',
      showTime: fp.showTime || '',
      time: fp.time || 0,
      venue: fp.venue || '',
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
    totalLeave: totalLeave,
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
      const asked = cleanMemberList(act.askForLeaveList).some(function (m) { return m.openid === openid })
      const hosted = act._openid === openid
      if (!joined && !asked && !hosted) continue
      await upsertFootprint(openid, act, joined ? '已报名' : (asked ? '请假' : '我发起'), joined)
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
  // 单条活动按 id 公开可读（供转发邀请页）；列表与所有写操作必须有微信身份
  if (action !== 'get' && !openid) return fail('无法获取用户身份')

  try {
    switch (action) {
      case 'list':
        return await listAction(openid, event)
      case 'nearby':
        return await nearbyAction(openid, event)
      case 'backfillFootprints':
        return await backfillFootprintsAction(openid)
      case 'get':
        return await getAction(event)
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
      case 'signUp':
        return await memberAction(event, openid, 'signUpList')
      case 'askForLeave':
        return await memberAction(event, openid, 'askForLeaveList')
      case 'removeMember':
        return await removeMemberAction(event, openid)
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
