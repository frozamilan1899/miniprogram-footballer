// 个人设置云端同步（按真实 OPENID 隔离）；头像仍存本地，不入库
// 所有云端读写串行排队，避免「保存」与「进入我的页拉取」并发导致旧值覆盖新值
const localSettings = require('./localSettings.js')

const NOTE_KEY = 'footballer_name_note'
const LOCATIONS_KEY = 'footballer_locations'

let queue = Promise.resolve()

function enqueue(task) {
  const next = queue.then(task, task)
  queue = next.catch(function () {})
  return next
}

function call(action, data) {
  const payload = Object.assign({ action: action }, data || {})
  return wx.cloud.callFunction({
    name: 'userSettings',
    data: payload
  }).then(function (res) {
    const result = res && res.result
    if (!result || !result.ok) {
      throw new Error((result && result.error) || '云端设置同步失败')
    }
    return result.data
  })
}

function writeLocal(field, value) {
  if (field === 'nameNote') {
    if (value) wx.setStorageSync(NOTE_KEY, value);
    else wx.removeStorageSync(NOTE_KEY)
  } else if (field === 'locations') {
    wx.setStorageSync(LOCATIONS_KEY, Array.isArray(value) ? value : [])
  } else if (field === 'preferences') {
    localSettings.savePreferences(value || {})
  }
}

function readLocal(field) {
  if (field === 'nameNote') return wx.getStorageSync(NOTE_KEY) || ''
  if (field === 'locations') return wx.getStorageSync(LOCATIONS_KEY) || []
  return localSettings.getPreferences()
}

// 从云端拉取并刷新本地缓存；云端首次为空时把本地设置上传作为初始数据
function syncFromCloud() {
  return enqueue(function () {
    // 本地有尚未补传的备份恢复数据：跳过云端覆盖，避免恢复的配置被云端旧值冲掉，
    // 补传由 backupRestore.resumePendingRestore 在登录就绪后完成
    if (localSettings.getPendingRestore()) return null;
    return call('get').then(function (data) {
      if (!data) {
        const localPayload = {
          nameNote: readLocal('nameNote'),
          locations: readLocal('locations'),
          preferences: readLocal('preferences')
        }
        return call('save', localPayload).catch(function () { return null })
      }
      writeLocal('nameNote', data.nameNote || '')
      writeLocal('locations', data.locations || [])
      if (data.preferences) writeLocal('preferences', data.preferences)
      return data
    }).catch(function (err) {
      console.warn('sync user settings failed:', err)
      return null
    })
  })
}

// 云端写入成功后再更新本地缓存，返回 Promise 供调用方等待确认
function saveField(field, value) {
  const payload = {}
  payload[field] = value
  return enqueue(function () {
    return call('save', payload).then(function (res) {
      writeLocal(field, value)
      return res
    })
  })
}

// 一次性把本地配置整体写回云端（用于备份恢复）
function saveSettings(payload) {
  return enqueue(function () {
    return call('save', payload || {})
  })
}

// 清空云端个人设置（与「清空全部本地数据」配套，避免再次同步时把旧备注拉回）
function clearCloud() {
  return enqueue(function () {
    return call('clear')
  })
}

module.exports = {
  syncFromCloud: syncFromCloud,
  saveField: saveField,
  saveSettings: saveSettings,
  clearCloud: clearCloud
};
