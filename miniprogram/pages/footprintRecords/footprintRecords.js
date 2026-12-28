const cloudActivities = require('../../common-js/cloudActivities.js');
const util = require('../../common-js/util.js');

Page({
  data: {
    records: [],
    dataLoaded: false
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

  loadRecords: function () {
    var that = this;
    return cloudActivities.myFootprint().then(function (data) {
      var records = (data && data.records) ? data.records : [];
      records.forEach(function (item) {
        var showTime = String(item.showTime || '');
        item.dateText = showTime.length >= 10 ? showTime.slice(5, 10) : '';
        item.subjectText = util.shortSubject(item.subject, 20);
      });
      that.setData({ records: records, dataLoaded: true });
    }).catch(function (err) {
      wx.showToast({ title: (err && err.message) || '加载失败', icon: 'none' });
      that.setData({ dataLoaded: true });
    });
  }
});
