const cloudActivities = require('../../common-js/cloudActivities.js');
const util = require('../../common-js/util.js');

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
        item.subjectText = util.shortSubject(item.subject, 20);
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
