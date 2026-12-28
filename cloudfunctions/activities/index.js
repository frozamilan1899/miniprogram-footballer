// 活动数据云函数：所有读写经服务端校验 OPENID，客户端集合权限为 ADMINWRITE
const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

const db = cloud.database()
const activities = db.collection('activities')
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

// 列表只返回与自己相关的活动：我发布的 + 我报名或请假的；分批扫描避免单次 100 条上限漏数据
async function listAction(openid) {
  const mine = []
  const batch = 100
  let skip = 0
  for (let round = 0; round < 10; round++) {
    const res = await activities.orderBy('updateTime', 'desc').skip(skip).limit(batch).get()
    const list = res.data || []
    if (!list.length) break
    list.forEach(function (act) {
      if (act._openid === openid) {
        mine.push(act)
        return
      }
      const signUp = cleanMemberList(act.signUpList)
      const ask = cleanMemberList(act.askForLeaveList)
      if (signUp.some(function (m) { return m.openid === openid }) ||
          ask.some(function (m) { return m.openid === openid })) {
        mine.push(act)
      }
    })
    skip += list.length
    if (list.length < batch) break
  }
  return ok(mine)
}

// 附近页：返回他人创建的活动（排除自己发布的），时间范围为过去 3 天内及未来
async function nearbyAction(openid) {
  const threeDaysAgo = Date.now() - 3 * 24 * 60 * 60 * 1000
  const _ = db.command
  const list = []
  const batch = 100
  let skip = 0
  for (let round = 0; round < 10; round++) {
    const res = await activities.where({ time: _.gte(threeDaysAgo) })
      .orderBy('time', 'asc').skip(skip).limit(batch).get()
    const page = res.data || []
    if (!page.length) break
    page.forEach(function (act) {
      if (act._openid !== openid) list.push(act)
    })
    skip += page.length
    if (page.length < batch) break
  }
  return ok(list)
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
  const subject = String(existing.subject || '').slice(0, 17)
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

async function createAction(event, openid) {
  const subject = String(event.subject || '').trim().slice(0, 60)
  const time = cleanNumber(event.time, 0)
  if (!subject) return fail('请填写活动主题')
  if (!time) return fail('请选择活动时间')

  const now = Date.now()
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
    updateTime: now
  }
  const res = await activities.add({ data: record })
  return ok(Object.assign({ _id: res._id }, record))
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
    const subject = String(event.subject || '').trim().slice(0, 60)
    if (!subject) return fail('请填写活动主题')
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
  return ok(Object.assign({}, existing, patch))
}

// 清空当前用户的全部云端活动数据：删除自己创建的活动；从他人活动中移除自己的报名/请假与订阅记录（不删他人活动）
async function clearMineAction(openid) {
  let deleted = 0
  let skip = 0
  while (true) {
    const res = await activities.where({ _openid: openid }).skip(skip).limit(100).get()
    const list = res.data || []
    if (!list.length) break
    for (const act of list) {
      await activities.doc(act._id).remove()
      deleted++
    }
    skip += list.length
    if (list.length < 100) break
  }

  let cleaned = 0
  skip = 0
  while (true) {
    const res = await activities.orderBy('updateTime', 'desc').skip(skip).limit(100).get()
    const list = res.data || []
    if (!list.length) break
    for (const act of list) {
      const oldSignUp = cleanMemberList(act.signUpList)
      const oldAsk = cleanMemberList(act.askForLeaveList)
      const oldReferred = Array.isArray(act.referredOpenIds) ? act.referredOpenIds : []
      const oldProgress = Array.isArray(act.subscribedForProgress) ? act.subscribedForProgress : []
      const oldCancel = Array.isArray(act.subscribedForCancel) ? act.subscribedForCancel : []
      const oldSubs = Array.isArray(act.subscribedOpenIds) ? act.subscribedOpenIds : []
      const signUpList = oldSignUp.filter(function (m) { return m.openid !== openid })
      const askForLeaveList = oldAsk.filter(function (m) { return m.openid !== openid })
      const referredOpenIds = oldReferred.filter(function (o) { return o !== openid })
      const subscribedForProgress = oldProgress.filter(function (o) { return o !== openid })
      const subscribedForCancel = oldCancel.filter(function (o) { return o !== openid })
      const subscribedOpenIds = oldSubs.filter(function (o) { return o !== openid })
      const changed = signUpList.length !== oldSignUp.length ||
        askForLeaveList.length !== oldAsk.length ||
        referredOpenIds.length !== oldReferred.length ||
        subscribedForProgress.length !== oldProgress.length ||
        subscribedForCancel.length !== oldCancel.length ||
        subscribedOpenIds.length !== oldSubs.length
      if (changed) {
        // 不修改 updateTime，避免影响分页与其他活动的排序
        await activities.doc(act._id).update({ data: {
          signUpList: signUpList,
          askForLeaveList: askForLeaveList,
          referredOpenIds: referredOpenIds,
          subscribedForProgress: subscribedForProgress,
          subscribedForCancel: subscribedForCancel,
          subscribedOpenIds: subscribedOpenIds
        } })
        cleaned++
      }
    }
    skip += list.length
    if (list.length < 100) break
  }
  return ok({ deleted: deleted, cleaned: cleaned })
}

async function footprintAction(openid) {
  const res = await activities.orderBy('time', 'desc').limit(100).get()
  const now = Date.now()
  const year = new Date(now).getFullYear()
  const list = res.data || []
  let totalJoined = 0
  let yearJoined = 0
  let totalLeave = 0
  const venues = {}
  const records = []

  list.forEach(function (act) {
    const signUp = cleanMemberList(act.signUpList)
    const askForLeave = cleanMemberList(act.askForLeaveList)
    const joined = signUp.some(function (m) { return m.openid === openid })
    const asked = askForLeave.some(function (m) { return m.openid === openid })
    const hosted = act._openid === openid
    if (!hosted && !joined && !asked) return

    if (joined) {
      totalJoined++
      if (act.time && new Date(act.time).getFullYear() === year) yearJoined++
      const venue = act.location && act.location.name
      if (venue) venues[venue] = true
    }
    if (asked) totalLeave++
    records.push({
      _id: act._id,
      subject: act.subject || '',
      showTime: act.showTime || '',
      time: act.time || 0,
      venue: (act.location && act.location.name) || '',
      status: joined ? '已报名' : (asked ? '请假' : '我发起'),
      expired: !!(act.time && act.time <= now)
    })
  })

  return ok({
    totalJoined: totalJoined,
    yearJoined: yearJoined,
    totalLeave: totalLeave,
    venueCount: Object.keys(venues).length,
    hosted: list.filter(function (a) { return a._openid === openid }).length,
    records: records.slice(0, 20)
  })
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
        return await listAction(openid)
      case 'nearby':
        return await nearbyAction(openid)
      case 'get':
        return await getAction(event)
      case 'subscribe':
        return await subscribeAction(event, openid)
      case 'create':
        return await createAction(event, openid)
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
