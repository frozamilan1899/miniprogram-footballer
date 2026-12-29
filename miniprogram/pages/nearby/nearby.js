const app = getApp();
var util = require('../../common-js/util.js');
var cloudActivities = require('../../common-js/cloudActivities.js');

Page({

  data: {
    option1: [
      { text: '所有距离', value: 0 },
      { text: '1km以内', value: 1 },
      { text: '5km以内', value: 2 },
      { text: '10km以内', value: 3 }
    ],
    option2: [
      { text: '所有时间', value: 'a' },
      { text: '三天以内', value: 'b' },
      { text: '一周以内', value: 'c' },
      { text: '半个月以内', value: 'd' }
    ],
    defaulValue1: 0,
    defaulValue2: 'a',
    distanceLabel: '所有距离',
    timeLabel: '所有时间',
    displayActivities: [],
    visibleActivities: [],
    hasMoreActivities: false,
    option1Value: 0,
    option2Value: 'a',
    currentCoordinate: {
      longitude: 108.95000,
      latitude: 34.26667
    },
    dataLoaded: false
  },

  onLoad: function () {
    this.getCurrentCoordinate(this);
    this.data.dataLoaded = true;
  },

  onShow: function () {
    this.loadNearbyActivities(0, true);
  },

  onUnload: function () {
    this.data.displayActivities = [];
    this.data.visibleActivities = [];
    this.data.dataLoaded = false;
  },

  onPullDownRefresh: function () {
    this.loadNearbyActivities(0, true);
  },

  onRefreshTap: function () {
    wx.startPullDownRefresh({});
  },

  onReachBottom: function () {
    if (!this.data.hasMoreActivities) return;
    this.loadNearbyActivities(this.data.displayActivities.length, false);
  },

  loadNearbyActivities: function (skip, replace) {
    var that = this;
    var distance = this.convertOption1ValueToRealData(this.data.option1Value);
    var intervalTime = this.convertOption2ValueToRealData(this.data.option2Value);
    var coord = this.data.currentCoordinate;
    return cloudActivities.nearby({
      skip: skip || 0,
      limit: 20,
      distance: distance,
      intervalTime: intervalTime,
      lat: coord.latitude,
      lng: coord.longitude
    }).then(function (res) {
      var items = (res && res.items) || [];
      var merged = replace ? items : (that.data.displayActivities || []).concat(items);
      var currentTime = Date.now();
      merged.forEach(function (activity) {
        activity.subjectText = util.shortSubject(activity.subject, 20);
        var status = util.getActivityStatus(activity, currentTime);
        activity.expired = status.expired;
        activity.inProgress = status.inProgress;
        activity.statusText = status.statusText;
        activity.venueText = util.venueText(activity.location);
        var expected = activity.expectedCount || 0;
        var signed = (activity.signUpList || []).length;
        activity.progressPercent = expected > 0
          ? Math.min(100, Math.round(signed / expected * 100)) : 0;
        activity.progressColor = util.getProgressColor(activity.progressPercent);
      });
      that.data.displayActivities = merged;
      that.setData({
        displayActivities: merged,
        visibleActivities: merged,
        hasMoreActivities: !!(res && res.hasMore),
        dataLoaded: true
      });
      wx.stopPullDownRefresh();
    }).catch(function (err) {
      console.warn('load nearby activities failed:', err);
      if (replace) {
        that.data.displayActivities = [];
        that.setData({ displayActivities: [], visibleActivities: [], hasMoreActivities: false, dataLoaded: true });
      }
      wx.stopPullDownRefresh();
      wx.showToast({ title: '刷新失败', icon: 'none' });
    });
  },

  onDistanceTap: function () {
    var that = this;
    var options = this.data.option1;
    wx.showActionSheet({
      itemList: options.map(function (o) { return o.text; }),
      success: function (res) {
        var picked = options[res.tapIndex];
        if (!picked) return;
        that.distanceChanged({ detail: picked.value });
        that.setData({ distanceLabel: picked.text });
      }
    });
  },

  onTimeTap: function () {
    var that = this;
    var options = this.data.option2;
    wx.showActionSheet({
      itemList: options.map(function (o) { return o.text; }),
      success: function (res) {
        var picked = options[res.tapIndex];
        if (!picked) return;
        that.intervalTimeChanged({ detail: picked.value });
        that.setData({ timeLabel: picked.text });
      }
    });
  },

  distanceChanged: function (value) {
    this.data.option1Value = value.detail;
    this.data.displayActivities = [];
    this.loadNearbyActivities(0, true);
  },

  intervalTimeChanged: function (value) {
    this.data.option2Value = value.detail;
    this.data.displayActivities = [];
    this.loadNearbyActivities(0, true);
  },

  convertOption1ValueToRealData: function (option1Value) {
    switch (option1Value) {
      case 1: return 1;
      case 2: return 5;
      case 3: return 10;
      default: return 0;
    }
  },

  convertOption2ValueToRealData: function (option2Value) {
    const oneDayTime = 24 * 60 * 60 * 1000;
    switch (option2Value) {
      case 'b': return 3 * oneDayTime;
      case 'c': return 7 * oneDayTime;
      case 'd': return 15 * oneDayTime;
      default: return 0;
    }
  },

  getCurrentCoordinate: function (_this) {
    wx.getFuzzyLocation({
      success: function (res) {
        _this.data.currentCoordinate.longitude = res.longitude;
        _this.data.currentCoordinate.latitude = res.latitude;
      },
      fail: function () {
        var locations = wx.getStorageSync(app.globalData.locationsKey) || [];
        if (locations.length > 0 && locations[0].location) {
          _this.data.currentCoordinate.longitude = locations[0].location.longitude;
          _this.data.currentCoordinate.latitude = locations[0].location.latitude;
          util.showToast('定位失败，已按常用位置估算距离');
        } else {
          util.showToast('定位失败且无常用位置，距离仅供参考');
        }
      },
      complete: function () {
        _this.loadNearbyActivities(0, true);
      }
    });
  }
});
