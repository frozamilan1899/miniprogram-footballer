const cloudActivities = require('../../common-js/cloudActivities.js');

Page({
  data: {
    records: [],
    dataLoaded: false,
    loading: false,
    loadError: false
  },

  onShow: function () {
    this.loadRecords();
  },

  onPullDownRefresh: function () {
    var that = this;
    this.loadRecords().then(function () {
      wx.stopPullDownRefresh();
    });
  },

  onRetry: function () {
    if (this.data.loading) return;
    this.loadRecords();
  },

  loadRecords: function () {
    var that = this;
    // 首次进入显示加载提示；已加载过则保留旧列表静默刷新
    if (!this.data.dataLoaded) {
      this.setData({ loading: true, loadError: false });
    }
    return cloudActivities.myFootprint().then(function (data) {
      var records = (data && data.records) ? data.records : [];
      records.forEach(function (item) {
        var showTime = String(item.showTime || '');
        item.dateText = showTime.length >= 10 ? showTime.slice(5, 10) : '';
        item.venueText = item.venue || '待定场地';
        // 旧快照可能缺 address（云端已按 activityId 回填，活动已删的回填不到）：
        // 有场地名没地址显示「地址未记录」，连场地名都没有才是真正的「待定场地」
        item.addressText = item.address || (item.venue ? '地址未记录' : '待定场地');
      });
      that.setData({ records: records, dataLoaded: true, loading: false, loadError: false });
    }).catch(function (err) {
      if (that.data.dataLoaded) {
        wx.showToast({ title: (err && err.message) || '加载失败', icon: 'none' });
        return;
      }
      that.setData({ loading: false, loadError: true });
    });
  }
});
