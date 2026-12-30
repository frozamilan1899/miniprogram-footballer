const app = getApp();
const localSettings = require('../../common-js/localSettings.js');
const cloudActivities = require('../../common-js/cloudActivities.js');
const cloudUserSettings = require('../../common-js/cloudUserSettings.js');

Page({
  syncAppGlobal: function () {
    if (!app || !app.globalData) return;
    // 云端已登录时保持真实 OPENID，不被备份里的本地标识覆盖
    if (!app.globalData.cloudOpenId) {
      const openid = wx.getStorageSync('footballer_local_openid');
      if (openid) app.globalData.openid = openid;
    }
    app.globalData.avatarUrl = wx.getStorageSync('footballer_avatar_url') || app.globalData.defaultAvatarUrl;
  },

  exportBackup: function () {
    const data = localSettings.getBackupData();
    const filePath = wx.env.USER_DATA_PATH + '/footballer-backup.json';
    const fs = wx.getFileSystemManager();
    try {
      fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
    } catch (err) {
      wx.showToast({ title: '备份文件生成失败', icon: 'none' });
      return;
    }
    const that = this;
    wx.shareFileMessage({
      filePath: filePath,
      fileName: '咱们球场见-备份.json',
      success: function () {
        wx.showToast({ title: '备份已导出', icon: 'success' });
      },
      fail: function () {
        wx.setClipboardData({
          data: JSON.stringify(data),
          success: function () {
            wx.showToast({ title: '已复制备份内容到剪贴板', icon: 'none' });
          },
          fail: function () {
            that.fallbackBackupTip();
          }
        });
      }
    });
  },

  fallbackBackupTip: function () {
    wx.showModal({
      title: '导出失败',
      content: '当前环境不支持文件分享，请在微信聊天中打开备份文件后重试',
      showCancel: false
    });
  },

  importBackup: function () {
    const that = this;
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['json'],
      success: function (res) {
        const file = res.tempFiles && res.tempFiles[0];
        if (!file) return;
        wx.getFileSystemManager().readFile({
          filePath: file.path,
          encoding: 'utf8',
          success: function (readRes) {
            let parsed;
            try {
              parsed = JSON.parse(readRes.data);
            } catch (err) {
              wx.showToast({ title: '备份文件格式不正确', icon: 'none' });
              return;
            }
            if (!parsed || !parsed.storage || typeof parsed.storage !== 'object') {
              wx.showToast({ title: '不是有效的备份文件', icon: 'none' });
              return;
            }
            wx.showModal({
              title: '导入数据恢复',
              content: '导入会覆盖当前本地数据与云端个人设置；备份中我发布的、云端已不存在的活动会重新上传，其余活动以云端为准，确认恢复？',
              confirmColor: '#FA5151',
              confirmText: '确认导入',
              success: function (confirmRes) {
                if (!confirmRes.confirm) return;
                const backupNote = String((parsed.storage && parsed.storage.footballer_name_note) || '').trim();
                if (backupNote.length > 20) {
                  wx.showToast({ title: '备注超过 20 字', icon: 'none' });
                  return;
                }
                // 先取出备份里的活动，再写本地：后续同步会以云端为准覆盖缓存
                const backupActivities = Array.isArray(parsed.storage.footballer_local_activities)
                  ? parsed.storage.footballer_local_activities : [];
                const ok = localSettings.applyBackupData(parsed);
                if (!ok) {
                  wx.showToast({ title: '导入失败', icon: 'none' });
                  return;
                }
                // 同步配置上云，避免进入「我的」页时被云端旧设置覆盖
                const finish = function (restoredCount) {
                  that.syncAppGlobal();
                  const extra = restoredCount > 0 ? '，已重新上传 ' + restoredCount + ' 场活动' : '';
                  wx.showToast({ title: '数据已恢复' + extra, icon: 'success' });
                };
                const syncActivities = function () {
                  if (!cloudActivities.isCloudReady()) return Promise.resolve(0);
                  // 云端已不存在的「我发布的」活动重新上云；云端仍存在的以云端为准
                  return cloudActivities.restoreActivitiesFromBackup(backupActivities)
                    .then(function (saved) { return (saved && saved.length) || 0; })
                    .catch(function (err) {
                      console.warn('restore activities failed:', err);
                      return -1;
                    });
                };
                if (cloudActivities.isCloudReady()) {
                  wx.showLoading({ title: '恢复中...' });
                  const settingsTask = cloudUserSettings.saveSettings({
                    nameNote: wx.getStorageSync('footballer_name_note') || '',
                    locations: wx.getStorageSync('footballer_locations') || [],
                    preferences: localSettings.getPreferences()
                  }).then(function () { return true; }).catch(function (err) {
                    console.warn('sync restored settings to cloud failed:', err);
                    return false;
                  });
                  const activitiesTask = syncActivities();
                  Promise.all([settingsTask, activitiesTask]).then(function (results) {
                    wx.hideLoading();
                    if (!results[0]) {
                      wx.showToast({ title: '配置同步失败', icon: 'none' });
                    } else if (results[1] < 0) {
                      wx.showToast({ title: '活动恢复失败，请重试', icon: 'none' });
                    } else {
                      finish(results[1]);
                    }
                  });
                } else {
                  finish(0);
                }
              }
            });
          },
          fail: function () {
            wx.showToast({ title: '读取备份文件失败', icon: 'none' });
          }
        });
      },
      fail: function () {}
    });
  }
});
