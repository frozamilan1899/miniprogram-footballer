const app = getApp();
const db = app.globalData.db || {};
const _ = db.command || {};
var localActivities = require('../../common-js/localActivities.js');
var cloudActivities = require('../../common-js/cloudActivities.js');

import Notify from '../../miniprogram_npm/@vant/weapp/notify/notify';
import Dialog from '../../miniprogram_npm/@vant/weapp/dialog/dialog';

Page({

  data: {
    dbName: "activities",
    avatarDbName: "avatars",
    openid: '',
    activities: [],
    activeCount: 0,
    dataLoaded: false,
    avatarUrl: '',
    nameNote: ''
  },

  onLoad: function (options) {
    console.log('activity page onLoad');
    // D2：首页胶囊收敛，只从具体活动页转发
    wx.hideShareMenu({});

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
    if (cloudActivities.isCloudReady()) {
      var that = this;
      cloudActivities.syncToCache().then(function () {
        that.onQuery(that);
      }).catch(function (err) {
        console.warn('sync cloud activities failed:', err);
      });
    }
  },

  onPullDownRefresh: function() {
    console.log("activity->onPullDownRefresh");
    var that = this;
    if (cloudActivities.isCloudReady()) {
      cloudActivities.syncToCache().then(function () {
        that.onQuery(that);
        wx.stopPullDownRefresh();
      }).catch(function (err) {
        console.warn('sync cloud activities failed:', err);
        that.onQuery(that);
        wx.stopPullDownRefresh();
      });
    } else {
      this.onQuery(this);
      wx.stopPullDownRefresh();
    }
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
    var weekNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    var activeCount = 0;
    for (let i = 0; i < activities.length; i++) {
      activities[i].expired = currentTime > activities[i].time;
      if (!activities[i].expired) {
        activeCount++;
      }
      var showParts = (activities[i].showTime || '').split(' ');
      var dateParts = (showParts[0] || '').split('-');
      activities[i].dateBadge = dateParts.length === 3
        ? parseInt(dateParts[1], 10) + '/' + parseInt(dateParts[2], 10)
        : (showParts[0] || '');
      activities[i].shortTime = showParts[1] || '';
      var activityDate = activities[i].time ? new Date(activities[i].time) : null;
      activities[i].weekDay = activityDate ? weekNames[activityDate.getDay()] : '';
      activities[i].statusText = activities[i].expired ? '已结束' : '报名中';
      var expected = activities[i].expectedCount || 0;
      var signed = (activities[i].signUpList || []).length;
      activities[i].progressPercent = expected > 0
        ? Math.min(100, Math.round(signed / expected * 100))
        : 0;
    }
    _this.data.activities = activities;
    _this.data.dataLoaded = true;
    _this.setData({
      activities: activities,
      activeCount: activeCount,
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
    _this.data.nameNote = wx.getStorageSync(app.globalData.noteKey) || '';
    _this.setData({
      avatarUrl: _this.data.avatarUrl,
      nameNote: _this.data.nameNote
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
      message: '确认删除这条活动？删除后无法恢复。',
      zIndex: 999
    }).then(() => {
      wx.showLoading({
        title: '删除中...',
      });
      var task = cloudActivities.isCloudReady()
        ? cloudActivities.remove(activityInfo._id)
        : Promise.resolve(localActivities.deleteLocalActivity(activityInfo._id));
      task.then(function () {
        that.onQuery(that);
        that.notify('success', '删除活动成功');
      }).catch(function (err) {
        that.notify('warning', '删除活动失败：' + (err && err.message ? err.message : '请重试'));
      }).then(function () {
        wx.hideLoading();
        instance.close();
      });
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