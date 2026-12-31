// 备份恢复补传：导入备份时本地立即恢复；若登录尚未就绪（cloudReady 为 false）
// 先记下待恢复标记，等登录成功后再把恢复的配置与备份里的活动补传云端，避免被云端旧数据覆盖
const localSettings = require('./localSettings.js');
const cloudActivities = require('./cloudActivities.js');
const cloudUserSettings = require('./cloudUserSettings.js');

function readRestoredSettings() {
  return {
    nameNote: wx.getStorageSync('footballer_name_note') || '',
    locations: wx.getStorageSync('footballer_locations') || [],
    preferences: localSettings.getPreferences()
  };
}

// 云端就绪后调用（可重复执行）：把本地恢复的配置与备份里云端已不存在的我发布活动补传云端，
// 全部成功后清除待恢复标记；失败保留标记，下次启动登录就绪后自动重试
function resumePendingRestore() {
  const pending = localSettings.getPendingRestore();
  if (!pending || !cloudActivities.isCloudReady()) return Promise.resolve(null);
  const settingsTask = cloudUserSettings.saveSettings(readRestoredSettings());
  const activitiesTask = cloudActivities.restoreActivitiesFromBackup(pending.activities || [])
    .then(function (saved) { return (saved && saved.length) || 0; });
  return Promise.all([settingsTask, activitiesTask]).then(function (results) {
    localSettings.clearPendingRestore();
    return { restoredCount: results[1] };
  });
}

module.exports = {
  resumePendingRestore: resumePendingRestore
};
