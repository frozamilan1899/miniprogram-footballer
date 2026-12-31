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

module.exports = {
  getPreferences: getPreferences,
  savePreferences: savePreferences,
  getDefaultVenueLocation: getDefaultVenueLocation,
  getBackupData: getBackupData,
  applyBackupData: applyBackupData,
  clearAllLocalData: clearAllLocalData
};
