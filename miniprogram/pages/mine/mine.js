const app = getApp();
const db = app.globalData.db || {};
const localSettings = require('../../common-js/localSettings.js');
const cloudUserSettings = require('../../common-js/cloudUserSettings.js');

Page({

  data: {
    avatarUrl: '',
    nameNote: '',
    durationText: '120 分钟',
    expectedCountText: '未设置',
    stats: {
      published: 0,
      signUps: 0,
      leaves: 0,
      expired: 0
    }
  },

  onLoad: function (options) {
    this.queryNoteRecord(this);
  },

  onShow: function () {
    var that = this;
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
      expectedCountText: prefs.defaultExpectedCount > 0 ? String(prefs.defaultExpectedCount) + ' 人' : '未设置',
      stats: localSettings.getActivityStats()
    });
  },

  queryNoteRecord: function (_this) {
    _this.data.avatarUrl = wx.getStorageSync(app.globalData.avatarKey) || app.globalData.avatarUrl;
    app.globalData.avatarUrl = _this.data.avatarUrl;
    _this.data.nameNote = wx.getStorageSync(app.globalData.noteKey) || '我的备注';
    _this.setData({
      avatarUrl: _this.data.avatarUrl,
      nameNote: _this.data.nameNote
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
      content: '本地单机版 v1.0\n活动与设置数据仅保存在当前设备，清空缓存或换机前请先在「数据管理」中导出备份。',
      confirmColor: '#07C160',
      showCancel: false
    });
  },
})
