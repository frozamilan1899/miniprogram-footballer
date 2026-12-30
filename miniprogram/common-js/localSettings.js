// 本地设置与数据备份封装（单机版，所有数据存于 wx Storage）
const PREFERENCES_KEY = 'footballer_preferences';
const DEFAULT_PREFERENCES = {
  defaultDuration: '120',
  defaultExpectedCount: 0,
  useFirstLocationAsDefault: false
};

const BACKUP_KEYS = [
  'footballer_local_activities',
  'footballer_avatar_url',
  'footballer_name_note',
  'footballer_locations',
  'footballer_local_openid',
  'footballer_preferences'
];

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
}

// 与三态口径一致：开球时刻 + 时长已过才算「已结束」，进行中不算
function isEndedActivity(activity, now) {
  const start = Number(activity && activity.time) || 0;
  if (!start) return false;
  let duration = parseInt((activity && activity.duration) || 120, 10);
  if (!Number.isFinite(duration) || duration <= 0) duration = 120;
  return now >= start + duration * 60 * 1000;
}

function getActivityStats() {
  const activities = wx.getStorageSync('footballer_local_activities');
  const list = Array.isArray(activities) ? activities : [];
  const now = Date.now();
  let signUps = 0;
  let leaves = 0;
  let expired = 0;
  list.forEach(function (activity) {
    signUps += Array.isArray(activity.signUpList) ? activity.signUpList.length : 0;
    leaves += Array.isArray(activity.askForLeaveList) ? activity.askForLeaveList.length : 0;
    if (isEndedActivity(activity, now)) {
      expired += 1;
    }
  });
  return {
    published: list.length,
    signUps: signUps,
    leaves: leaves,
    expired: expired
  };
}

function clearExpiredActivities() {
  const activities = wx.getStorageSync('footballer_local_activities');
  if (!Array.isArray(activities)) return 0;
  const now = Date.now();
  const remaining = activities.filter(function (activity) {
    return !isEndedActivity(activity, now);
  });
  const removed = activities.length - remaining.length;
  if (removed > 0) {
    wx.setStorageSync('footballer_local_activities', remaining);
  }
  return removed;
}

module.exports = {
  PREFERENCES_KEY: PREFERENCES_KEY,
  BACKUP_KEYS: BACKUP_KEYS,
  getPreferences: getPreferences,
  savePreferences: savePreferences,
  getDefaultVenueLocation: getDefaultVenueLocation,
  getBackupData: getBackupData,
  applyBackupData: applyBackupData,
  clearAllLocalData: clearAllLocalData,
  getActivityStats: getActivityStats,
  clearExpiredActivities: clearExpiredActivities
};
