const app = getApp();
const util = require('../../common-js/util.js');
const localSettings = require('../../common-js/localSettings.js');
const cloudActivities = require('../../common-js/cloudActivities.js');
const cloudUserSettings = require('../../common-js/cloudUserSettings.js');

// 与首页一致：只有自己发布的活动才可清理
function isOwnActivity(activity) {
  if (!activity) return false;
  const ownerId = activity._openid;
  if (!ownerId || String(ownerId).indexOf('local_') === 0) return true;
  return ownerId === (app.globalData.cloudOpenId || app.globalData.openid);
}

// 与首页三态口径一致：只有真正结束（开球时刻 + 时长已过）才算「已结束活动」，进行中的活动不清理
function isExpired(activity, now) {
  if (!activity || !activity.time) return false;
  return util.getActivityStatus(activity, now).code === 'ended';
}

Page({
  data: {
    stats: {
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
    const now = Date.now();
    const expired = cloudActivities.readCache().filter(function (a) {
      return isOwnActivity(a) && isExpired(a, now);
    }).length;
    this.setData({ stats: { expired: expired } });
  },

  syncAppGlobal: function (resetIdentity) {
    if (!app || !app.globalData) return;
    if (resetIdentity) {
      const openid = 'local_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
      wx.setStorageSync('footballer_local_openid', openid);
      // 云端已登录时保持真实 OPENID，不被新生成的本地标识覆盖
      if (!app.globalData.cloudOpenId) app.globalData.openid = openid;
    } else if (!app.globalData.cloudOpenId) {
      const openid = wx.getStorageSync('footballer_local_openid');
      if (openid) app.globalData.openid = openid;
    }
    app.globalData.avatarUrl = wx.getStorageSync('footballer_avatar_url') || app.globalData.defaultAvatarUrl;
  },

  clearExpired: function () {
    const expired = this.data.stats.expired;
    if (expired === 0) {
      wx.showToast({ title: '无已结束活动', icon: 'none' });
      return;
    }
    const that = this;
    wx.showModal({
      title: '清理已结束活动',
      content: '将删除 ' + expired + ' 场我发布的已结束活动，他人活动与未结束的活动不受影响，确认清理？',
      confirmColor: '#07C160',
      success: function (res) {
        if (!res.confirm) return;
        if (cloudActivities.isCloudReady()) {
          const now = Date.now();
          const ids = cloudActivities.readCache()
            .filter(function (a) { return isOwnActivity(a) && isExpired(a, now); })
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
            wx.showToast({ title: '清理失败', icon: 'none' });
          });
        } else {
          const now = Date.now();
          const cached = cloudActivities.readCache();
          const remaining = cached.filter(function (a) {
            return !(isOwnActivity(a) && isExpired(a, now));
          });
          const removed = cached.length - remaining.length;
          if (removed > 0) wx.setStorageSync('footballer_local_activities', remaining);
          that.refreshStats();
          wx.showToast({ title: '已清理 ' + removed + ' 场', icon: 'success' });
        }
      }
    });
  },

  clearAllData: function () {
    const that = this;
    wx.showModal({
      title: '清空全部数据',
      content: '将清空本地与云端数据：您发布的活动、个人足迹、备注、常用位置与偏好设置；他人活动与足迹不受影响，确认清空？',
      confirmColor: '#FA5151',
      confirmText: '确认清空',
      success: function (res) {
        if (!res.confirm) return;
        const finish = function () {
          localSettings.clearAllLocalData();
          wx.setStorageSync('footballer_footprint_backfilled', true);
          that.syncAppGlobal(true);
          that.refreshStats();
          wx.showToast({ title: '已清空数据', icon: 'success' });
        };
        if (cloudActivities.isCloudReady()) {
          wx.showLoading({ title: '清理中...' });
          // 串行：先清自己的活动与足迹，再清设置并写下 activitiesClearedAt，最后用过滤后的 list 刷新缓存
          cloudActivities.clearMine()
            .then(function () { return cloudUserSettings.clearCloud(); })
            .then(function () { return cloudActivities.syncToCache(); })
            .then(function () {
              wx.hideLoading();
              finish();
            }).catch(function (err) {
            wx.hideLoading();
            console.warn('clear all cloud data failed:', err);
            wx.showToast({ title: '清空失败，请重试', icon: 'none' });
          });
        } else {
          finish();
        }
      }
    });
  }
});
