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
    recordCount: 0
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

  loadFootprint: function () {
    var that = this;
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
        recordCount: (data && data.records) ? data.records.length : 0
      });
    }).catch(function (err) {
      wx.showToast({ title: (err && err.message) || '加载失败', icon: 'none' });
    });
  }
});
