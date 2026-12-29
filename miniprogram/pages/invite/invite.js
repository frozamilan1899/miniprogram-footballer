const sharePayload = require('../../common-js/sharePayload.js');
const cloudActivities = require('../../common-js/cloudActivities.js');
const util = require('../../common-js/util.js');

const app = getApp();

Page({
  data: {
    invalid: false,
    loading: false,
    activityId: '',
    sourceText: '来自分享卡片快照',
    subject: '',
    dateBadge: '',
    monthText: '',
    dayText: '',
    weekDay: '',
    shortTime: '',
    duration: '120',
    locationName: '',
    locationAddress: '',
    signUpCount: 0,
    expectedCount: 0,
    progressPercent: 0,
    progressColor: '#07C160',
    statusText: '报名中',
    expired: false,
    note: '',
    signUpList: [],
    askForLeaveList: [],
    myStatus: '',
    myOpenId: ''
  },

  onLoad: function (options) {
    var payload = sharePayload.parseShareQuery(options);
    var id = payload ? payload.id : (options && options.id ? String(options.id) : '');
    if (payload) {
      this.applySnapshot(payload);
    }
    if (id) {
      this.data.activityId = id;
      this.loadCloud(id, !payload);
    } else if (!payload) {
      this.setData({ invalid: true });
    }
  },

  onShow: function () {
    // 首次进入由 onLoad 拉取；从其他页面返回时刷新实时数据
    if (this.didLoadCloud && this.data.activityId) {
      this.loadCloud(this.data.activityId, false);
    }
  },

  applySnapshot: function (payload) {
    var formatted = sharePayload.formatTime(payload.time);
    var status = util.getActivityStatus({ time: payload.time, duration: payload.duration }, Date.now());
    var percent = payload.expectedCount > 0
      ? Math.min(100, Math.round(payload.signUpCount / payload.expectedCount * 100))
      : 0;
    this.setData({
      invalid: false,
      sourceText: '来自分享卡片快照',
      subject: util.shortSubject(payload.subject, 20),
      dateBadge: formatted.dateBadge,
      monthText: formatted.monthText,
      dayText: formatted.dayText,
      weekDay: formatted.weekDay,
      shortTime: formatted.shortTime,
      duration: payload.duration,
      locationName: payload.locationName,
      locationAddress: payload.locationAddress || '',
      signUpCount: payload.signUpCount,
      expectedCount: payload.expectedCount,
      progressPercent: percent,
      progressColor: util.getProgressColor(percent),
      statusText: status.statusText,
      expired: status.expired,
      inProgress: status.inProgress,
      note: payload.note,
      signUpList: [],
      askForLeaveList: [],
      myStatus: ''
    });
  },

  loadCloud: function (id, showLoading) {
    var that = this;
    if (showLoading) that.setData({ loading: true });
    cloudActivities.get(id).then(function (activity) {
      that.setData({ loading: false });
      that.didLoadCloud = true;
      that.applyCloud(activity);
    }).catch(function () {
      that.setData({ loading: false });
      // 有快照时保留快照展示；无快照时判定邀请失效
      if (!that.data.subject) {
        that.setData({ invalid: true });
      } else {
        that.setData({ sourceText: '来自分享卡片快照' });
      }
    });
  },

  applyCloud: function (activity) {
    if (!activity || !activity.time) {
      this.setData({ invalid: true });
      return;
    }
    var formatted = sharePayload.formatTime(activity.time);
    var status = util.getActivityStatus(activity, Date.now());
    var signUpList = Array.isArray(activity.signUpList) ? activity.signUpList : [];
    var askForLeaveList = Array.isArray(activity.askForLeaveList) ? activity.askForLeaveList : [];
    var expected = Number(activity.expectedCount) || 0;
    var percent = expected > 0
      ? Math.min(100, Math.round(signUpList.length / expected * 100))
      : 0;
    var openid = app.globalData.cloudOpenId || '';
    var myStatus = '';
    if (openid) {
      if (signUpList.some(function (m) { return m && m.openid === openid; })) myStatus = 'signUp';
      else if (askForLeaveList.some(function (m) { return m && m.openid === openid; })) myStatus = 'askForLeave';
    }
    this.setData({
      invalid: false,
      activityId: activity._id || this.data.activityId,
      sourceText: '实时云端数据',
      subject: util.shortSubject(activity.subject, 20),
      dateBadge: formatted.dateBadge,
      monthText: formatted.monthText,
      dayText: formatted.dayText,
      weekDay: formatted.weekDay,
      shortTime: formatted.shortTime,
      duration: String(activity.duration || '120'),
      locationName: (activity.location && activity.location.name) || '待定场地',
      locationAddress: (activity.location && activity.location.address) || '',
      signUpCount: signUpList.length,
      expectedCount: expected,
      progressPercent: percent,
      progressColor: util.getProgressColor(percent),
      statusText: status.statusText,
      expired: status.expired,
      inProgress: status.inProgress,
      note: '',
      signUpList: signUpList,
      askForLeaveList: askForLeaveList,
      myStatus: myStatus,
      myOpenId: openid
    });
  },

  join: function (kind) {
    var that = this;
    if (!this.data.activityId) {
      wx.showToast({ title: '活动不存在', icon: 'none' });
      return;
    }
    if (this.data.expired) {
      wx.showToast({ title: this.data.inProgress ? '活动进行中' : '活动已结束', icon: 'none' });
      return;
    }
    var isSignUp = kind === 'signUp';
    var defaultName = wx.getStorageSync(app.globalData.noteKey) || '';
    wx.showModal({
      title: isSignUp ? '我要报名' : '我要请假',
      editable: true,
      placeholderText: '输入你的姓名',
      content: defaultName,
      confirmText: '确定',
      cancelText: '取消',
      success: function (res) {
        if (!res.confirm) return;
        var name = String(res.content || '').trim();
        if (!name) {
          wx.showToast({ title: '请填写姓名', icon: 'none' });
          return;
        }
        wx.showLoading({ title: '提交中' });
        var task = isSignUp
          ? cloudActivities.signUp(that.data.activityId, name)
          : cloudActivities.askForLeave(that.data.activityId, name);
        task.then(function () {
          wx.hideLoading();
          wx.showToast({ title: isSignUp ? '报名成功' : '请假成功', icon: 'success' });
          that.loadCloud(that.data.activityId, false);
        }).catch(function (err) {
          wx.hideLoading();
          wx.showToast({ title: (err && err.message) || '操作失败', icon: 'none' });
        });
      }
    });
  },

  doSignUp: function () {
    this.join('signUp');
  },

  doAskForLeave: function () {
    this.join('askForLeave');
  },

  goHome: function () {
    wx.reLaunch({ url: '/pages/activity/activity' });
  }
});
