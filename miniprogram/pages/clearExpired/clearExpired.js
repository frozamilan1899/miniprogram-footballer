const app = getApp();
const util = require('../../common-js/util.js');
const localSettings = require('../../common-js/localSettings.js');
const cloudActivities = require('../../common-js/cloudActivities.js');
const cloudUserSettings = require('../../common-js/cloudUserSettings.js');

// 与首页一致：只有明确属于自己发布的活动才可清理
// 缺少 _openid 的条目（脱敏视图）无法确认归属，一律不计入、不删除
function isOwnActivity(activity) {
  if (!activity) return false;
  const ownerId = activity._openid;
  if (!ownerId) return false;
  if (String(ownerId).indexOf('local_') === 0) return true;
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
    },
    statsLoaded: false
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
    this.setData({ stats: { expired: expired }, statsLoaded: true });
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
    if (!this.data.statsLoaded) {
      wx.showToast({ title: '正在同步数据，请稍候', icon: 'none' });
      return;
    }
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
        const now = Date.now();
        const cached = cloudActivities.readCache();
        const ids = cached
          .filter(function (a) { return isOwnActivity(a) && isExpired(a, now); })
          .map(function (a) { return a._id; });
        if (!ids.length) {
          that.refreshStats();
          wx.showToast({ title: '无已结束活动', icon: 'none' });
          return;
        }
        if (cloudActivities.isCloudReady()) {
          wx.showLoading({ title: '清理中...' });
          // 一次云调用最多接收 200 个 id：超过时分批串行删除，避免只删掉前 200 场却提示全部清理
          const BATCH_LIMIT = 200;
          const chunks = [];
          for (let i = 0; i < ids.length; i += BATCH_LIMIT) {
            chunks.push(ids.slice(i, i + BATCH_LIMIT));
          }
          const removed = [];
          const failed = [];
          let chain = Promise.resolve();
          chunks.forEach(function (chunk) {
            chain = chain.then(function () {
              return cloudActivities.removeBatch(chunk).then(function (result) {
                ((result && result.removed) || []).forEach(function (id) { removed.push(id); });
                ((result && result.failed) || []).forEach(function (id) { failed.push(id); });
              }).catch(function (err) {
                console.warn('removeBatch chunk failed:', err && err.message);
                chunk.forEach(function (id) { failed.push(id); });
              });
            });
          });
          chain.then(function () {
            // 删除已成功，缓存刷新失败不应再报「清理失败」：以服务端返回的删除结果为准
            return cloudActivities.syncToCache().catch(function (err) {
              console.warn('sync after clear expired failed:', err);
            }).then(function () {
              wx.hideLoading();
              that.refreshStats();
              const tip = failed.length
                ? '已清理 ' + removed.length + ' 场，' + failed.length + ' 场失败'
                : '已清理 ' + removed.length + ' 场';
              wx.showToast({ title: tip, icon: failed.length ? 'none' : 'success' });
            });
          }).catch(function (err) {
            wx.hideLoading();
            console.warn('clear expired failed:', err);
            wx.showToast({ title: '清理失败，请重试', icon: 'none' });
          });
        } else {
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
