const cloudActivities = require('../../common-js/cloudActivities.js');

Page({
  data: {
    stats: {
      totalJoined: 0,
      yearJoined: 0,
      totalLeave: 0,
      venueCount: 0,
      hosted: 0
    },
    activityStats: {
      published: 0,
      signUps: 0,
      leaves: 0,
      expired: 0
    },
    recordCount: 0,
    currentYear: new Date().getFullYear(),
    // loaded 区分「还没拉到数据」与「拉到了但给的是 0」：未加载时数字显示占位符，不冒充 0
    loaded: false,
    loading: false,
    loadError: false
  },

  onShow: function () {
    this.loadFootprint();
  },

  onPullDownRefresh: function () {
    var that = this;
    this.loadFootprint().then(function () {
      wx.stopPullDownRefresh();
    });
  },

  onRetry: function () {
    if (this.data.loading) return;
    this.loadFootprint();
  },

  loadFootprint: function () {
    var that = this;
    // 只在首次进入时展示加载态；从其它页面返回时保留旧数字静默刷新，避免数字闪一下
    if (!this.data.loaded) {
      this.setData({ loading: true, loadError: false });
    }
    // 首次进入时把现存活动中的个人参与历史迁移到 footprints 集合，仅执行一次
    var prepare = wx.getStorageSync('footballer_footprint_backfilled')
      ? Promise.resolve()
      : cloudActivities.backfillFootprints().then(function () {
          wx.setStorageSync('footballer_footprint_backfilled', true);
        }).catch(function () {});
    return prepare.then(function () {
      return cloudActivities.myFootprint();
    }).then(function (data) {
      that.setData({
        stats: {
          totalJoined: (data && data.totalJoined) || 0,
          yearJoined: (data && data.yearJoined) || 0,
          totalLeave: (data && data.totalLeave) || 0,
          venueCount: (data && data.venueCount) || 0,
          hosted: (data && data.hosted) || 0
        },
        activityStats: {
          published: (data && data.published) || 0,
          signUps: (data && data.receivedSignUps) || 0,
          leaves: (data && data.receivedLeaves) || 0
        },
        recordCount: (data && data.records) ? data.records.length : 0,
        loaded: true,
        loading: false,
        loadError: false
      });
    }).catch(function (err) {
      // 已有数据时刷新失败保留旧数字，只轻提示；首次加载失败则明确标出可重试
      if (that.data.loaded) {
        wx.showToast({ title: (err && err.message) || '加载失败', icon: 'none' });
        return;
      }
      that.setData({ loading: false, loadError: true });
    });
  }
});
