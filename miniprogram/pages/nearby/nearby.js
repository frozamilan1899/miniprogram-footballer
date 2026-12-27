const app = getApp();
const db = app.globalData.db || {};
const _ = db.command || {};

var util = require('../../common-js/util.js');
var localActivities = require('../../common-js/localActivities.js');
var cloudActivities = require('../../common-js/cloudActivities.js');

Page({

  data: {
    dbName: "activities",
    option1: [{
        text: '所有距离',
        value: 0
      },
      {
        text: '1km以内',
        value: 1
      },
      {
        text: '5km以内',
        value: 2
      },
      {
        text: '10km以内',
        value: 3
      }
    ],
    option2: [{
        text: '所有时间',
        value: 'a'
      },
      {
        text: '三天以内',
        value: 'b'
      },
      {
        text: '一周以内',
        value: 'c'
      },
      {
        text: '半个月以内',
        value: 'd'
      }
    ],
    defaulValue1: 0,
    defaulValue2: 'a',
    distanceLabel: '所有距离',
    timeLabel: '所有时间',
    // -----------------------------
    allActivities: [],
    displayActivities: [],
    middleDataArray: [{
      id: '',
      distToLoc: 0,
      intervalToNow: 0
    }],
    option1Value: 0,
    option2Value: 'a',
    // -----------------------------
    currentCoordinate: {
      longitude: 108.95000,
      latitude: 34.26667
    },
    // -----------------------------
    dataLoaded: false
  },

  onLoad: function(options) {
    this.getCurrentCoordinate(this);
    this.data.dataLoaded = true;
  },

  onShow: function() {
    var that = this;
    if (cloudActivities.isCloudReady()) {
      cloudActivities.syncToCache().then(function () {
        that.queryAllActivities(that);
      }).catch(function (err) {
        console.warn('sync cloud activities failed:', err);
        that.queryAllActivities(that);
      });
    } else {
      this.queryAllActivities(this);
    }
  },

  onUnload: function() {
    this.data.allActivities = [];
    this.data.displayActivities = [];
    this.data.dataLoaded = false;
  },

  onPullDownRefresh: function() {
    console.log("nearby->onPullDownRefresh");
    var that = this;
    if (cloudActivities.isCloudReady()) {
      cloudActivities.syncToCache().then(function () {
        that.queryAllActivities(that);
        wx.stopPullDownRefresh();
      }).catch(function (err) {
        console.warn('sync cloud activities failed:', err);
        that.queryAllActivities(that);
        wx.stopPullDownRefresh();
      });
    } else {
      this.queryAllActivities(this);
      wx.stopPullDownRefresh();
    }
  },

  queryAllActivities: function(_this) {
    // 附近最多展示过去 3 天内的本地活动，以及未来活动
    var currentTime = (new Date()).getTime();
    var threeDaysAgo = currentTime - 3 * 24 * 60 * 60 * 1000;
    var allActivities = localActivities.getLocalActivities().filter(function (activity) {
      return activity.time && activity.time >= threeDaysAgo;
    }).sort(function (a, b) {
      return a.time - b.time;
    });
    allActivities.forEach(function (activity) {
      activity.expired = currentTime > activity.time;
      activity.statusText = activity.expired ? '已结束' : '报名中';
      var expected = activity.expectedCount || 0;
      var signed = (activity.signUpList || []).length;
      activity.progressPercent = expected > 0
        ? Math.min(100, Math.round(signed / expected * 100))
        : 0;
    });
    _this.data.allActivities = allActivities;
    _this.createMiddleData(_this);
    _this.filterActivities(_this);
    _this.checkCanIOpenDisplayActivities(_this);
    _this.setData({
      displayActivities: _this.data.displayActivities,
      dataLoaded: true
    });
    wx.stopPullDownRefresh();
  },

  createMiddleData: function(_this) {
    _this.data.middleDataArray = [];
    var currentTime = (new Date()).getTime();
    for (let i = 0; i < _this.data.allActivities.length; i++) {
      let activity = _this.data.allActivities[i];
      let distToLoc = util.getDistance(_this.data.currentCoordinate.latitude, _this.data.currentCoordinate.longitude, activity.location.latitude, activity.location.longitude);
      let intervalToNow = activity.time - currentTime;
      var middleData = {
        id: activity._id,
        distToLoc: distToLoc,
        intervalToNow: intervalToNow,
      };
      _this.data.middleDataArray.push(middleData);
      _this.data.allActivities[i].distToLoc = distToLoc.toFixed(2);
    }
  },

  filterActivities: function(_this) {
    // 转换选项值
    var distance = _this.convertOption1ValueToRealData(_this.data.option1Value);
    var intervalTime = _this.convertOption2ValueToRealData(_this.data.option2Value);
    var tmpActivityIds = [];
    if (0 == distance && 0 == intervalTime) {
      _this.data.displayActivities = _this.data.allActivities;
    } else {
      // 核心过滤
      for (let i = 0; i < _this.data.middleDataArray.length; i++) {
        let middleData = _this.data.middleDataArray[i];
        if (0 == distance) {
          if (intervalTime >= middleData.intervalToNow) {
            tmpActivityIds.push(middleData.id);
          }
        }
        else if (0 == intervalTime) {
          if (distance >= middleData.distToLoc) {
            tmpActivityIds.push(middleData.id);
          }
        }
        else {
          if (distance >= middleData.distToLoc && intervalTime >= middleData.intervalToNow) {
            tmpActivityIds.push(middleData.id);
          }
        }
      }
      // 组装displayActivities
      _this.data.displayActivities = [];
      for (let i = 0; i < tmpActivityIds.length; i++) {
        let activityId = tmpActivityIds[i];
        for (let j = 0; j < _this.data.allActivities.length; j++) {
          let activity = _this.data.allActivities[j];
          if (activityId == activity._id) {
            _this.data.displayActivities.push(activity);
            break;
          }
        }
      }
    }
  },

  checkCanIOpenDisplayActivities: function(_this) {
    for (let i = 0; i < _this.data.displayActivities.length; i++) {
      let displayActivity = _this.data.displayActivities[i];
      if (-1 == displayActivity.referredOpenIds.indexOf(app.globalData.openid)) {
        _this.data.displayActivities[i].canOpen = false;
        _this.data.displayActivities[i].navigatePage = '';
      } else {
        _this.data.displayActivities[i].canOpen = true;
        _this.data.displayActivities[i].navigatePage = '../editActivity/editActivity?id=' + displayActivity._id;
      }
    }
  },

  onDistanceTap: function() {
    var that = this;
    var options = this.data.option1;
    wx.showActionSheet({
      itemList: options.map(function (o) { return o.text; }),
      success: function(res) {
        var picked = options[res.tapIndex];
        if (!picked) return;
        that.distanceChanged({ detail: picked.value });
        that.setData({ distanceLabel: picked.text });
      }
    });
  },

  onTimeTap: function() {
    var that = this;
    var options = this.data.option2;
    wx.showActionSheet({
      itemList: options.map(function (o) { return o.text; }),
      success: function(res) {
        var picked = options[res.tapIndex];
        if (!picked) return;
        that.intervalTimeChanged({ detail: picked.value });
        that.setData({ timeLabel: picked.text });
      }
    });
  },

  onCardTap: function(e) {
    var canOpen = e.currentTarget.dataset.canopen;
    var id = e.currentTarget.dataset.id;
    if (!canOpen || !id) return;
    wx.navigateTo({ url: '../editActivity/editActivity?id=' + id });
  },

  goPublish: function() {
    wx.navigateTo({ url: '../editActivity/editActivity' });
  },

  distanceChanged: function(value) {
    console.log(value);
    this.data.displayActivities = [];
    this.data.option1Value = value.detail;
    this.filterActivities(this);
    this.checkCanIOpenDisplayActivities(this);
    this.setData({
      displayActivities: this.data.displayActivities
    });
  },

  intervalTimeChanged: function(value) {
    console.log(value);
    this.data.displayActivities = [];
    this.data.option2Value = value.detail;
    this.filterActivities(this);
    this.checkCanIOpenDisplayActivities(this);
    this.setData({
      displayActivities: this.data.displayActivities
    });
  },

  convertOption1ValueToRealData: function(option1Value) {
    var distance = 0;
    switch (option1Value) {
      case 0:
        {
          distance = 0;
          break;
        }
      case 1:
        {
          distance = 1;
          break;
        }
      case 2:
        {
          distance = 5;
          break;
        }
      case 3:
        {
          distance = 10;
          break;
        }
    }
    return distance;
  },

  convertOption2ValueToRealData: function(option2Value) {
    var intervalTime = 0;
    let oneDayTime = 24 * 60 * 60 * 1000;
    switch (option2Value) {
      case 'a':
        {
          intervalTime = 0;
          break;
        }
      case 'b':
        {
          intervalTime = 3 * oneDayTime;
          break;
        }
      case 'c':
        {
          intervalTime = 7 * oneDayTime;
          break;
        }
      case 'd':
        {
          intervalTime = 15 * oneDayTime;
          break;
        }
    }
    return intervalTime;
  },

  getCurrentCoordinate: function(_this) {
    wx.getLocation({
      success: function(res) {
        console.log(res);
        _this.data.currentCoordinate.longitude = res.longitude;
        _this.data.currentCoordinate.latitude = res.latitude;
      },
      fail: function(res) {
        console.log(res);
        // 定位失败时回退到常用位置，而非静默使用默认坐标
        var locations = wx.getStorageSync(app.globalData.locationsKey) || [];
        if (locations.length > 0 && locations[0].location) {
          _this.data.currentCoordinate.longitude = locations[0].location.longitude;
          _this.data.currentCoordinate.latitude = locations[0].location.latitude;
          util.showToast('定位失败，已按常用位置估算距离');
        } else {
          util.showToast('定位失败且无常用位置，距离仅供参考');
        }
      },
      complete: function(res) {
        _this.queryAllActivities(_this);
      }
    })
  },
})