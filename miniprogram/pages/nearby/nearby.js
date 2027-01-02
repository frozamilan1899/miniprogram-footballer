var util = require('../../common-js/util.js');
var activityTypes = require('../../common-js/activityTypes.js');
var cloudActivities = require('../../common-js/cloudActivities.js');
var userLocation = require('../../common-js/userLocation.js');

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
    currentCoordinate: userLocation.getFallbackCoordinate(),
    dataLoaded: false,
    loading: true,
    loadError: false,
    locationReady: false,
    requestSeq: 0
  },

  onLoad: function () {
    this.data.locationReady = false;
    this.getCurrentCoordinate(this);
  },

  onShow: function () {
    // 首次定位完成前不加载，避免旧坐标请求覆盖真实坐标结果
    if (!this.data.locationReady) return;
    this.loadNearbyActivities(0, true);
  },

  onUnload: function () {
    this.data.displayActivities = [];
    this.data.visibleActivities = [];
    this.data.dataLoaded = false;
  },

  onPullDownRefresh: function () {
    if (!this.data.locationReady) {
      this.getCurrentCoordinate(this);
      return;
    }
    this.loadNearbyActivities(0, true);
  },

  onRefreshTap: function () {
    wx.startPullDownRefresh({});
  },

  onReachBottom: function () {
    if (this.data.loading || !this.data.hasMoreActivities) return;
    this.loadNearbyActivities(this.data.displayActivities.length, false);
  },

  loadNearbyActivities: function (skip, replace) {
    var that = this;
    var seq = ++that.data.requestSeq;
    var distance = this.convertOption1ValueToRealData(this.data.option1Value);
    var intervalTime = this.convertOption2ValueToRealData(this.data.option2Value);
    var coord = this.data.currentCoordinate;
    if (replace) {
      this.setData({ loading: true, loadError: false });
    }
    return cloudActivities.nearby({
      skip: skip || 0,
      limit: 20,
      distance: distance,
      intervalTime: intervalTime,
      lat: coord.latitude,
      lng: coord.longitude
    }).then(function (res) {
      if (seq !== that.data.requestSeq) return;
      var items = (res && res.items) || [];
      var merged = replace ? items : (that.data.displayActivities || []).concat(items);
      var currentTime = Date.now();
      merged.forEach(function (activity) {
        activity.titleText = util.activityTitle(activity);
        activity.typeLabel = activityTypes.labelOf(activity.activityType);
        var status = util.getActivityStatus(activity, currentTime);
        activity.expired = status.expired;
        activity.inProgress = status.inProgress;
        activity.statusText = status.statusText;
        activity.venueText = util.venueText(activity.location);
        var expected = activity.expectedCount || 0;
        var signed = activity.signUpCount || 0;
        activity.progressPercent = expected > 0
          ? Math.min(100, Math.round(signed / expected * 100)) : 0;
        activity.progressColor = util.getProgressColor(activity.progressPercent);
      });
      that.data.displayActivities = merged;
      that.setData({
        displayActivities: merged,
        visibleActivities: merged,
        hasMoreActivities: !!(res && res.hasMore),
        dataLoaded: true,
        loading: false,
        loadError: false
      });
      wx.stopPullDownRefresh();
    }).catch(function (err) {
      if (seq !== that.data.requestSeq) return;
      console.warn('load nearby activities failed:', err);
      var hasExisting = (that.data.displayActivities || []).length > 0;
      if (replace && !hasExisting) {
        // 首次加载 / 切换筛选且当前确实没有列表可展示：进入失败态，允许重新加载
        that.data.displayActivities = [];
        that.setData({
          displayActivities: [],
          visibleActivities: [],
          hasMoreActivities: false,
          dataLoaded: true,
          loading: false,
          loadError: true
        });
        wx.showToast({ title: '加载失败', icon: 'none' });
      } else {
        // 已有列表（下拉刷新、上拉加载失败）保留旧数据，避免误以为附近活动被清空
        that.setData({ loading: false });
        wx.showToast({ title: replace ? '刷新失败' : '加载失败', icon: 'none' });
      }
      wx.stopPullDownRefresh();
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
    this.setData({ displayActivities: [], visibleActivities: [], loading: true });
    if (this.data.locationReady) this.loadNearbyActivities(0, true);
  },

  intervalTimeChanged: function (value) {
    this.data.option2Value = value.detail;
    this.data.displayActivities = [];
    this.setData({ displayActivities: [], visibleActivities: [], loading: true });
    if (this.data.locationReady) this.loadNearbyActivities(0, true);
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
    userLocation.resolveCurrentCoordinate().then(function (result) {
      _this.data.currentCoordinate.longitude = result.coordinate.longitude;
      _this.data.currentCoordinate.latitude = result.coordinate.latitude;
      _this.data.locationReady = true;
      if (result.source === 'last') {
        util.showToast('定位失败，已按上次位置筛选');
      } else if (result.source === 'venue') {
        util.showToast('定位失败，已按常用位置估算距离');
      } else if (result.source === 'default') {
        util.showToast('定位失败且无常用位置，距离仅供参考');
      } else if (result.source === 'fallback') {
        util.showToast('定位不可用，已按上次位置筛选');
      }
      _this.loadNearbyActivities(0, true);
    });
  }
});
