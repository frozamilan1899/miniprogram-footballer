const app = getApp();
const localSettings = require('../../common-js/localSettings.js');
const cloudActivities = require('../../common-js/cloudActivities.js');

Page({
  data: {
    stats: {
      published: 0,
      signUps: 0,
      leaves: 0,
      expired: 0
    }
  },

  onShow: function () {
    var that = this;
    cloudActivities.syncToCache().then(function () {
      that.refreshStats();
    }).catch(function () {
      that.refreshStats();
    });
  },

  refreshStats: function () {
    this.setData({
      stats: localSettings.getActivityStats()
    });
  },

  syncAppGlobal: function (resetIdentity) {
    if (!app || !app.globalData) return;
    if (resetIdentity) {
      const openid = 'local_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
      wx.setStorageSync('footballer_local_openid', openid);
      app.globalData.openid = openid;
    } else {
      const openid = wx.getStorageSync('footballer_local_openid');
      if (openid) app.globalData.openid = openid;
    }
    app.globalData.avatarUrl = wx.getStorageSync('footballer_avatar_url') || app.globalData.defaultAvatarUrl;
  },

  clearExpired: function () {
    const expired = this.data.stats.expired;
    if (expired === 0) {
      wx.showToast({ title: '没有已结束的活动', icon: 'none' });
      return;
    }
    const that = this;
    wx.showModal({
      title: '清理已结束活动',
      content: '将删除 ' + expired + ' 场已结束活动，未结束的活动不受影响，确认清理？',
      confirmColor: '#07C160',
      success: function (res) {
        if (!res.confirm) return;
        if (cloudActivities.isCloudReady()) {
          const now = Date.now();
          const ids = cloudActivities.readCache()
            .filter(function (a) { return a.time && a.time < now; })
            .map(function (a) { return a._id; });
          let chain = Promise.resolve(0);
          ids.forEach(function (id) {
            chain = chain.then(function (count) {
              return cloudActivities.remove(id).then(function () { return count + 1; })
                .catch(function () { return count; });
            });
          });
          chain.then(function (removed) {
            return cloudActivities.syncToCache().then(function () { return removed; });
          }).then(function (removed) {
            that.refreshStats();
            wx.showToast({ title: '已清理 ' + removed + ' 场', icon: 'success' });
          }).catch(function () {
            wx.showToast({ title: '清理失败，请重试', icon: 'none' });
          });
        } else {
          const removed = localSettings.clearExpiredActivities();
          that.refreshStats();
          wx.showToast({ title: '已清理 ' + removed + ' 场', icon: 'success' });
        }
      }
    });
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
              content: '导入会覆盖当前本地数据，确认恢复？',
              confirmColor: '#FA5151',
              confirmText: '确认导入',
              success: function (confirmRes) {
                if (!confirmRes.confirm) return;
                const ok = localSettings.applyBackupData(parsed);
                if (ok) {
                  that.syncAppGlobal();
                  that.refreshStats();
                  wx.showToast({ title: '数据已恢复', icon: 'success' });
                } else {
                  wx.showToast({ title: '导入失败', icon: 'none' });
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
  },

  clearAllData: function () {
    const that = this;
    wx.showModal({
      title: '清空全部本地数据',
      content: '将删除所有活动、头像、备注、常用位置与偏好设置，且无法恢复，确认清空？',
      confirmColor: '#FA5151',
      confirmText: '确认清空',
      success: function (res) {
        if (!res.confirm) return;
        localSettings.clearAllLocalData();
        that.syncAppGlobal(true);
        that.refreshStats();
        wx.showToast({ title: '已清空本地数据', icon: 'success' });
      }
    });
  }
});
