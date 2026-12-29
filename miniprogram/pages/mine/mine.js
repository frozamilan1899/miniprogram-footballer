const app = getApp();
const db = app.globalData.db || {};
const localSettings = require('../../common-js/localSettings.js');
const cloudUserSettings = require('../../common-js/cloudUserSettings.js');
const cloudConfig = require('../../common-js/cloudConfig.js');

Page({

  data: {
    appVersion: cloudConfig.getAppVersion(),
    avatarUrl: '',
    nameNote: '',
    durationText: '120 分钟',
    expectedCountText: '未设置',
    locationCount: 0
  },

  onLoad: function (options) {
    this.queryNoteRecord(this);
  },

  onShow: function () {
    var that = this;
    this.setData({ appVersion: cloudConfig.getAppVersion() });
    cloudUserSettings.syncFromCloud().then(function () {
      that.queryNoteRecord(that);
      that.refreshSettings();
    });
  },

  onPullDownRefresh: function() {
    this.queryNoteRecord(this);
    this.refreshSettings();
  },

  refreshSettings: function () {
    const prefs = localSettings.getPreferences();
    this.setData({
      durationText: prefs.defaultDuration + ' 分钟',
      expectedCountText: prefs.defaultExpectedCount > 0 ? String(prefs.defaultExpectedCount) + ' 人' : '未设置'
    });
  },

  queryNoteRecord: function (_this) {
    _this.data.avatarUrl = wx.getStorageSync(app.globalData.avatarKey) || app.globalData.avatarUrl;
    app.globalData.avatarUrl = _this.data.avatarUrl;
    _this.data.nameNote = wx.getStorageSync(app.globalData.noteKey) || '我的备注';
    const locations = wx.getStorageSync(app.globalData.locationsKey) || [];
    _this.setData({
      avatarUrl: _this.data.avatarUrl,
      nameNote: _this.data.nameNote,
      locationCount: Array.isArray(locations) ? locations.length : 0
    });
    wx.stopPullDownRefresh();
  },

  onChooseAvatar: function(e) {
    var avatarUrl = e.detail.avatarUrl;
    if (!avatarUrl) return;
    wx.setStorageSync(app.globalData.avatarKey, avatarUrl);
    app.globalData.avatarUrl = avatarUrl;
    this.setData({
      avatarUrl: avatarUrl
    });
  },

  openSettingPage: function() {
    wx.openSetting({
      success(res) {
        console.log(res.authSetting)
      }
    });
  },

  showAbout: function () {
    wx.showModal({
      title: '关于咱们球场见',
      content: '咱们球场见 v' + cloudConfig.getAppVersion() + '\n面向足球群的约球与足迹记录工具：发起比赛、在线报名请假、查看附近球局与活动通知，记录自己的足球足迹。',
      confirmColor: '#07C160',
      showCancel: false
    });
  },
})
