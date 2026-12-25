const app = getApp();
const db = app.globalData.db || {};

Page({

  data: {
    avatarUrl: '',
    nameNote: ''
  },

  onLoad: function (options) {
    this.queryNoteRecord(this);
  },

  onShow: function () {
    this.setData({
      nameNote: this.data.nameNote
    });
  },

  onPullDownRefresh: function() {
    this.queryNoteRecord(this);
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

  openSettingPage: function() {
    wx.openSetting({
      success(res) {
        console.log(res.authSetting)
      }
    });
  },
})