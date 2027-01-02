// 本地设置与数据备份封装（单机版，所有数据存于 wx Storage）
const PREFERENCES_KEY = 'footballer_preferences';
const DEFAULT_PREFERENCES = {
  defaultDuration: '120',
  defaultExpectedCount: 0,
  useFirstLocationAsDefault: false
};

const LEGACY_NOTE_KEY = 'footballer_name_note';
const BACKUP_KEYS = [
  'footballer_local_activities',
  'footballer_avatar_url',
  'footballer_locations',
  'footballer_local_openid',
  'footballer_preferences'
];

// 待补传云端备份（登录未就绪时导入的备份）：等 cloudReady 后再把恢复的数据同步到云端
const PENDING_RESTORE_KEY = 'footballer_pending_restore';

function getPendingRestore() {
  const pending = wx.getStorageSync(PENDING_RESTORE_KEY);
  return (pending && typeof pending === 'object') ? pending : null;
}

function savePendingRestore(activities) {
  const payload = {
    createdAt: Date.now(),
    activities: Array.isArray(activities) ? activities : []
  };
  wx.setStorageSync(PENDING_RESTORE_KEY, payload);
  return payload;
}

function clearPendingRestore() {
  wx.removeStorageSync(PENDING_RESTORE_KEY);
}

function getPreferences() {
  const saved = wx.getStorageSync(PREFERENCES_KEY);
  if (!saved || typeof saved !== 'object') {
    return Object.assign({}, DEFAULT_PREFERENCES);
  }
  return Object.assign({}, DEFAULT_PREFERENCES, saved);
}

function savePreferences(prefs) {
  const clean = Object.assign({}, DEFAULT_PREFERENCES, {
    defaultDuration: String(prefs.defaultDuration || '120'),
    defaultExpectedCount: Number(prefs.defaultExpectedCount) || 0,
    useFirstLocationAsDefault: !!prefs.useFirstLocationAsDefault
  });
  wx.setStorageSync(PREFERENCES_KEY, clean);
  return clean;
}

function getDefaultVenueLocation() {
  const prefs = getPreferences();
  if (!prefs.useFirstLocationAsDefault) return null;
  const locations = wx.getStorageSync('footballer_locations');
  if (!Array.isArray(locations) || !locations.length) return null;
  const first = locations[0].location;
  if (!first || !first.name) return null;
  return Object.assign({}, first);
}

function getBackupData() {
  const data = {
    version: 1,
    exportedAt: new Date().toISOString(),
    storage: {}
  };
  BACKUP_KEYS.forEach(function (key) {
    const value = wx.getStorageSync(key);
    if (value !== '' && value !== undefined && value !== null) {
      data.storage[key] = value;
    }
  });
  return data;
}

function applyBackupData(data) {
  if (!data || typeof data !== 'object' || !data.storage || typeof data.storage !== 'object') {
    return false;
  }
  // 先清空所有可备份的本地项再写入：备份里缺失的项（例如备份时已清空备注或没有常用位置）
  // 必须回到默认值，不能沿用导入前的旧值，否则导入后仍显示旧数据并覆盖云端
  BACKUP_KEYS.forEach(function (key) {
    wx.removeStorageSync(key);
  });
  wx.removeStorageSync(LEGACY_NOTE_KEY);
  Object.keys(data.storage).forEach(function (key) {
    if (BACKUP_KEYS.indexOf(key) !== -1) {
      wx.setStorageSync(key, data.storage[key]);
    }
  });
  return true;
}

function clearAllLocalData() {
  BACKUP_KEYS.forEach(function (key) {
    wx.removeStorageSync(key);
  });
  wx.removeStorageSync(LEGACY_NOTE_KEY);
  wx.removeStorageSync(PENDING_RESTORE_KEY);
}

module.exports = {
  getPreferences: getPreferences,
  savePreferences: savePreferences,
  getDefaultVenueLocation: getDefaultVenueLocation,
  getBackupData: getBackupData,
  applyBackupData: applyBackupData,
  clearAllLocalData: clearAllLocalData,
  getPendingRestore: getPendingRestore,
  savePendingRestore: savePendingRestore,
  clearPendingRestore: clearPendingRestore
};
