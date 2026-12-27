const app = getApp();
const db = app.globalData.db || {};
const _ = db.command || {};
var localActivities = require('../../common-js/localActivities.js');

import Notify from '../../miniprogram_npm/@vant/weapp/notify/notify';
import Dialog from '../../miniprogram_npm/@vant/weapp/dialog/dialog';

Page({

  data: {
    dbName: "activities",
    avatarDbName: "avatars",
    openid: '',
    activities: [],
    dataLoaded: false,
    avatarUrl: ''
  },

  onLoad: function (options) {
    console.log('activity page onLoad');
    // 显示胶囊按键里的“转发”按钮
    wx.showShareMenu({
      withShareTicket: true
    });

    if (app.globalData.openid != null && app.globalData.openid != '') {
      this.data.openid = app.globalData.openid;
    } else {
      var that = this;
      app.CallbackFn = data => {
        console.log('CallbackFn.data-->' + data)
        that.data.openid = data;
        that.onQuery(that);
      }
    }
  },

  onShow: function() {
    console.log("activity->onShow");
    this.onQuery(this);
  },

  onPullDownRefresh: function() {
    console.log("activity->onPullDownRefresh");
    this.onQuery(this);
  },

  onShareAppMessage: function (option) {
    console.log(option);
    var shareTitle = "发布足球活动和比赛，精彩\"有\"你！";
    var sharePath = "/pages/activity/activity";
    return {
      title: shareTitle,
      imageUrl: "../../images/playground.png",
      path: sharePath,
      success: function(res) {
        console.log(res);
      },
      fail: function(res) {
        console.log(res);
      }
    }
  },

  onQuery: function(_this) {
    _this.queryAvatarUrl(_this);
    var activities = localActivities.getLocalActivities();
    var currentTime = new Date().getTime();
    for (let i = 0; i < activities.length; i++) {
      if (currentTime > activities[i].time) {
        activities[i].expired = true;
      }
    }
    _this.data.activities = activities;
    _this.data.dataLoaded = true;
    _this.setData({
      activities: activities,
      dataLoaded: true
    });
    wx.stopPullDownRefresh();
  },

  onCellClose(e) {
    console.log('delete button tap');
    var dataIndex = parseInt(e.currentTarget.dataset.index);
    const { position, instance } = e.detail;
    switch (position) {
      case 'left':
      case 'cell':
        instance.close();
        break;
      case 'right':
        this.deleteActivity(dataIndex, instance);
        break;
    }
  },

  onChooseAvatar: function (e) {
    console.log(e.detail.avatarUrl)
    this.data.avatarUrl = e.detail.avatarUrl;
    this.setData({
      avatarUrl: this.data.avatarUrl
    });
    this.saveAvatarUrl(this)
  },

  queryAvatarUrl: function(_this) {
    if (0 == _this.data.openid.length) return;
    _this.data.avatarUrl = wx.getStorageSync(app.globalData.avatarKey) || app.globalData.avatarUrl;
    app.globalData.avatarUrl = _this.data.avatarUrl;
    _this.setData({
      avatarUrl: _this.data.avatarUrl
    });
  },

  saveAvatarUrl: function(_this) {
    wx.setStorageSync(app.globalData.avatarKey, _this.data.avatarUrl);
    app.globalData.avatarUrl = _this.data.avatarUrl;
  },

  deleteActivity: function (dataIndex, instance) {
    var activityInfo = this.data.activities[dataIndex];
    if (!activityInfo) {
      instance.close();
      return;
    }
    var that = this;
    Dialog.confirm({
      title: '提示',
      message: '确认删除这条本地活动？删除后无法恢复。',
      zIndex: 999
    }).then(() => {
      wx.showLoading({
        title: '删除中...',
      });
      if (localActivities.deleteLocalActivity(activityInfo._id)) {
        that.onQuery(that);
        that.notify('success', '删除活动成功');
      } else {
        that.notify('warning', '删除活动失败');
      }
      wx.hideLoading();
      instance.close();
    }).catch(() => {
      // on cancel
      instance.close();
    });
  },

  toEditPage: function(e) {
    var page_url = '/pages/editActivity/editActivity';
    wx.navigateTo({
      url: page_url,
    });
  },

  notify: function (tp, msg) {
    Notify({
      type: tp,
      message: msg,
      duration: 2000
    });
  }
})