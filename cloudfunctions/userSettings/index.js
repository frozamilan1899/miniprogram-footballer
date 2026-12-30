// 用户个人设置云函数：按真实 OPENID 隔离，头像保持本地不入库
const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const settings = cloud.database().collection('userSettings')

function fail(message) {
  return { ok: false, error: message }
}

function ok(data) {
  return { ok: true, data: data }
}

function cleanPreferences(raw) {
  const prefs = raw && typeof raw === 'object' ? raw : {}
  const count = parseInt(prefs.defaultExpectedCount, 10)
  return {
    defaultDuration: String(prefs.defaultDuration || '120').slice(0, 8),
    defaultExpectedCount: Number.isFinite(count) ? Math.max(0, Math.min(100, count)) : 0,
    useFirstLocationAsDefault: !!prefs.useFirstLocationAsDefault
  }
}

function cleanLocations(raw) {
  if (!Array.isArray(raw)) return []
  return raw.slice(0, 50).filter(function (item) {
    return item && item.location && item.location.name
  }).map(function (item) {
    return {
      _id: String(item._id || ''),
      location: {
        longitude: Number(item.location.longitude) || 0,
        latitude: Number(item.location.latitude) || 0,
        name: String(item.location.name || '').slice(0, 40),
        court: String(item.location.court || '').trim().slice(0, 20),
        address: String(item.location.address || '').slice(0, 80)
      }
    }
  })
}

exports.main = async function (event) {
  const openid = cloud.getWXContext().OPENID
  if (!openid) return fail('无法获取用户身份')
  const action = String(event.action || '')

  try {
    if (action === 'get') {
      const res = await settings.where({ _openid: openid }).get()
      const doc = res.data && res.data[0]
      return ok(doc ? {
        nameNote: String(doc.nameNote || ''),
        locations: cleanLocations(doc.locations),
        preferences: cleanPreferences(doc.preferences)
      } : null)
    }

    if (action === 'save') {
      const patch = { updateTime: Date.now() }
      if (event.nameNote !== undefined) {
        const note = String(event.nameNote || '').trim()
        if (note.length > 20) return fail('备注不能超过 20 个字或字符')
        patch.nameNote = note
      }
      if (event.locations !== undefined) patch.locations = cleanLocations(event.locations)
      if (event.preferences !== undefined) patch.preferences = cleanPreferences(event.preferences)

      const res = await settings.where({ _openid: openid }).get()
      if (res.data && res.data.length) {
        await settings.doc(res.data[0]._id).update({ data: patch })
      } else {
        await settings.add({ data: Object.assign({ _openid: openid }, patch) })
      }
      return ok(patch)
    }

    // 清空个人配置但保留文档，并写下活动清空时间戳供 activities 云函数过滤清空前已存在的他人活动
    if (action === 'clear') {
      const clearedAt = Date.now()
      const patch = {
        nameNote: '',
        locations: [],
        preferences: cleanPreferences(null),
        activitiesClearedAt: clearedAt,
        updateTime: clearedAt
      }
      const res = await settings.where({ _openid: openid }).get()
      const list = res.data || []
      if (list.length) {
        for (const doc of list) {
          await settings.doc(doc._id).update({ data: patch })
        }
      } else {
        await settings.add({ data: Object.assign({ _openid: openid }, patch) })
      }
      return ok({ clearedAt: clearedAt })
    }

    return fail('未知操作：' + action)
  } catch (err) {
    console.error('userSettings error:', action, err)
    return fail(err && err.message ? err.message : String(err))
  }
}
