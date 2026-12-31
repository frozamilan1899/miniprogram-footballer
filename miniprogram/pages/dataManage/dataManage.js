const app = getApp();
const localSettings = require('../../common-js/localSettings.js');
const cloudActivities = require('../../common-js/cloudActivities.js');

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
                // 无论云端是否就绪都先记下待补传标记：云端就绪时立即执行，未就绪或失败时
                // 等登录成功后由 backupRestore.resumePendingRestore 自动补传，成功后清除标记
                localSettings.savePendingRestore(backupActivities);
                const finishLocalOnly = function () {
                  that.syncAppGlobal();
                  wx.showToast({ title: '已恢复本地数据，联网后自动同步云端', icon: 'none' });
                };
                const finish = function (restoredCount) {
                  that.syncAppGlobal();
                  const extra = restoredCount > 0 ? '，已重新上传 ' + restoredCount + ' 场活动' : '';
                  wx.showToast({ title: '数据已恢复' + extra, icon: 'success' });
                };
                if (cloudActivities.isCloudReady()) {
                  const backupRestore = require('../../common-js/backupRestore.js');
                  wx.showLoading({ title: '恢复中...' });
                  backupRestore.resumePendingRestore().then(function (res) {
                    wx.hideLoading();
                    finish((res && res.restoredCount) || 0);
                  }).catch(function (err) {
                    wx.hideLoading();
                    console.warn('resume pending restore failed:', err);
                    // 本地已恢复，标记保留：下次启动登录就绪后自动重试补传
                    that.syncAppGlobal();
                    wx.showToast({ title: '本地已恢复，云端同步失败，稍后自动重试', icon: 'none' });
                  });
                } else {
                  finishLocalOnly();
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
