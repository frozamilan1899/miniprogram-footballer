const sharePayload = require('../../common-js/sharePayload.js');

Page({
  data: {
    invalid: false,
    subject: '',
    dateBadge: '',
    weekDay: '',
    shortTime: '',
    duration: '120',
    locationName: '',
    signUpCount: 0,
    expectedCount: 0,
    progressPercent: 0,
    statusText: '报名中',
    expired: false,
    note: ''
  },

  onLoad: function (options) {
    var payload = sharePayload.parseShareQuery(options);
    if (!payload) {
      this.setData({ invalid: true });
      return;
    }
    var formatted = sharePayload.formatTime(payload.time);
    var expired = Date.now() > payload.time;
    var percent = payload.expectedCount > 0
      ? Math.min(100, Math.round(payload.signUpCount / payload.expectedCount * 100))
      : 0;
    this.setData({
      invalid: false,
      subject: payload.subject,
      dateBadge: formatted.dateBadge,
      weekDay: formatted.weekDay,
      shortTime: formatted.shortTime,
      duration: payload.duration,
      locationName: payload.locationName,
      signUpCount: payload.signUpCount,
      expectedCount: payload.expectedCount,
      progressPercent: percent,
      statusText: expired ? '已结束' : '报名中',
      expired: expired,
      note: payload.note
    });
  },

  goHome: function () {
    wx.reLaunch({ url: '/pages/activity/activity' });
  }
});
