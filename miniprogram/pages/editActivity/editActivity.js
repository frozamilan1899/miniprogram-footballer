const app = getApp();
var util = require('../../common-js/util.js');
const db = app.globalData.db || {};
const _ = db.command || {};
var localActivities = require('../../common-js/localActivities.js');
var cloudActivities = require('../../common-js/cloudActivities.js');
var localSettings = require('../../common-js/localSettings.js');
var sharePayload = require('../../common-js/sharePayload.js');

import Notify from '../../miniprogram_npm/@vant/weapp/notify/notify';
import Dialog from '../../miniprogram_npm/@vant/weapp/dialog/dialog';

Page({
  data: {
    dbName: "activities",
    activityId: "",
    activityInfo: {
      subject: "",
      time: "",
      showTime: "",
      duration: "120",
      expectedCount: 0,
      expectedCountInput: '',
      signUpList: [],
      askForLeaveList: [],
      location: {
        longitude: 0.0,
        latitude: 0.0,
        name: '',
        address: ''
      },
      updateTime: 0,
      referredOpenIds: []
    },
    signUpMap: {
      content: ""
    },
    askForLeaveMap: {
      content: ""
    },
    publishNewActivity: true,
    submitButtonText: '发布活动',
    pendingLocationFromPicker: false,
    publisher: true,
    subjectDisabled: false,
    timeDisabled: false,
    locationDisabled: false,
    expired: false,
    // ------------------------------
    markers: [],
    currentLocation: {
      longitude: 108.95000,
      latitude: 34.26667,
      name: '',
      address: ''
    },
    // ------------------------------
    showTimePickerFlag: false,
    formatter(type, value) {
      if (type === 'year') {
        return `${value}年`;
      }
      if (type === 'month') {
        return `${value}月`;
      }
      if (type === 'day') {
        return `${value}日`;
      }
      return value;
    },
    filter(type, options) {
      if (type === 'minute') {
        let filteredOptions = options.filter((option) => option % 30 === 0);
        if (0 == filteredOptions.length) filteredOptions.push(options[0]);
        return filteredOptions;
      }
      return options;
    },
    // ------------------------------
    sharePicUrl: "",
    // ------------------------------
    hideAuthMsgBtnFlag: true,
    // ------------------------------
    nameNote: '',
    // ------------------------------
    showDurationPickerFlag: false,
    durationColumns: ['30', '60', '90', '120', '150', '180']
  },

  onLoad: function(options) {
    console.log(options);
    if ('id' in options) {
      // 打开已有数据的活动，因为有id
      this.data.publishNewActivity = false;
      this.data.activityId = options.id;
      if (app.globalData.shared) {
        this.queryDataFromCloud();
      } else {
        this.queryDataFromCache();
      }
    } else {
      this.data.publishNewActivity = true;
      // 应用发布偏好（默认时长、默认参与人数）
      var prefs = localSettings.getPreferences();
      this.data.activityInfo.duration = prefs.defaultDuration || '120';
      this.data.activityInfo.expectedCount = prefs.defaultExpectedCount || 0;
      this.data.activityInfo.expectedCountInput = prefs.defaultExpectedCount > 0
        ? String(prefs.defaultExpectedCount) : '';
      //获取当前位置
      this.getCurrentLocation();
    }

    // 设置按钮文案与转发活动按钮是否可以操作
    this.setData({
      publishNewActivity: this.data.publishNewActivity,
      submitButtonText: this.data.publishNewActivity ? '发布活动' : '保存修改'
    });

    // 这是胶囊按键里的“转发”按钮是否可以显示
    if (this.data.publishNewActivity) {
      wx.hideShareMenu({});
    } else {
      wx.showShareMenu({
        withShareTicket: true
      });
    }

    // 是否从通知服务中的小程序模板启动
    if (app.globalData.needAuthMsg) {
      // 如果是，表明已经接收到一次订阅消息，更改自己的订阅消息状态
      // 其实如果接收到，别人已经更改过一次，这里属于二次验证
      this.data.hideAuthMsgBtnFlag = false;
      this.updateAuthRecord(this, false, true);
    } else {
      // 如果不是，获取订阅消息的授权状态并按需显示授权按钮
      this.queryAuthRecord(this);
    } 

    // 获取名称备注
    this.queryNoteRecord(this);
  },

  onShow: function(options) {
    console.log(options);
    // 仅从常用位置页选中回传时应用 data.location，避免其他页面返回时覆盖已保存场地
    if (this.data.pendingLocationFromPicker) {
      var location = this.data.location;
      if (location) {
        this.setLocation(this, location);
      }
      this.data.pendingLocationFromPicker = false;
      this.setData({
        location: null
      });
    }
  },

  onUnload: function() {
    this.renderPage(this, false);
    this.data.publishNewActivity = true;
    this.data.publisher = true;
    this.data.expired = false;
    this.data.showTimePickerFlag = false;
    this.data.showDurationPickerFlag = false;
    this.data.hideAuthMsgBtnFlag = true;
    this.data.pendingLocationFromPicker = false;
  },

  onShareAppMessage: function(option) {
    var activity = this.data.activityInfo;
    var query = sharePayload.buildShareQuery(activity, wx.getStorageSync(app.globalData.noteKey) || '');
    return {
      title: sharePayload.buildShareTitle(activity),
      imageUrl: '../../images/playground.png',
      path: '/pages/invite/invite?' + query
    };
  },

  queryDataFromCloud: function() {
    // 来自分享卡片，从云数据中获取指定id的活动信息
    wx.showLoading({
      title: '加载中',
    });
    var that = this;
    db.collection(that.data.dbName).where({
      _id: that.data.activityId
    }).get({
      success: res => {
        if (res.data.length > 0) {
          that.data.activityInfo = res.data[0];
          that.checkActivityExpired(that);
          that.adjustUIItems(that);
        }
      },
      fail: res => {
        console.log(res);
        that.notify('warning', '当前活动已被发布者删除');
      },
      complete: res => {
        that.queryAndSetLoacation(that);
        wx.hideLoading();
      }
    });

    // 10秒钟后没有数据返回，关闭loading
    setTimeout(function() {
      wx.hideLoading();
      wx.stopPullDownRefresh();
    }, 10000);
  },

  queryDataFromCache: function() {
    // 优先从本地活动列表中获取指定id的活动信息
    var cachedActivities = localActivities.getLocalActivities();
    var found = false;
    for (let i = 0; i < cachedActivities.length; i++) {
      let cachedActivity = cachedActivities[i];
      if (this.data.activityId == cachedActivity._id) {
        this.data.activityInfo = cachedActivity;
        found = true;
        break;
      }
    }
    if (!found) {
      // 如果从缓存中未能找到对应的活动，那么从云上查询
      this.queryDataFromCloud();
    }
    this.checkActivityExpired(this);
    this.adjustUIItems(this);
    this.queryAndSetLoacation(this);
  },

  checkActivityExpired: function(_this) {
    // 检查本场活动是否已过期
    var currentTime = new Date().getTime();
    if (currentTime > _this.data.activityInfo.time) {
      _this.data.expired = true;
    } else {
      _this.data.expired = false;
    }
  },

  guardEditable: function() {
    if (this.data.expired) {
      this.notify('warning', '活动已结束，不能修改');
      return false;
    }
    return true;
  },

  adjustUIItems: function(_this) {
    // 检查本场活动是否为自己发布的活动
    if (_this.data.activityInfo._openid != app.globalData.openid) {
      _this.data.publisher = false;
      _this.renderPage(_this, true);
    }
    // 若本场活动已过期将部分控件设置为不可用
    if (_this.data.expired) {
      _this.renderPage(_this, true);
      _this.notify('warning', '活动已过期');
    } else {
      _this.checkTagListForClose(_this);
    }
  },

  checkTagListForClose: function(_this) {
    // 本地参与名单/请假名单均可在本机删除
    for (let i = 0; i < _this.data.activityInfo.signUpList.length; i++) {
      if (_this.data.activityInfo.signUpList[i] != null) {
        _this.data.activityInfo.signUpList[i].close = true;
      }
    }
    for (let i = 0; i < _this.data.activityInfo.askForLeaveList.length; i++) {
      if (_this.data.activityInfo.askForLeaveList[i] != null) {
        _this.data.activityInfo.askForLeaveList[i].close = true;
      }
    }
  },

  queryAndSetLoacation: function(_this) {
    // 获取并设置活动位置信息
    _this.data.currentLocation = _this.data.activityInfo.location;
    var markers = _this.createMarkers(_this.data.activityInfo.location);
    _this.data.markers = markers;
    console.log(_this.data.activityInfo);
    _this.deleteNoneElementsInArray(_this);
    var expected = _this.data.activityInfo.expectedCount;
    _this.setData({
      activityInfo: _this.data.activityInfo,
      markers: _this.data.markers,
      expectedCountInput: (expected > 0) ? String(expected) : ''
    });
  },

  renderPage: function(_this, disabled) {
    // 渲染页面
    if (!_this.data.publisher || _this.data.expired) {
      _this.data.subjectDisabled = disabled;
      _this.data.timeDisabled = disabled;
      _this.data.locationDisabled = disabled;
      _this.setData({
        publisher: _this.data.publisher,
        subjectDisabled: _this.data.subjectDisabled,
        timeDisabled: _this.data.timeDisabled,
        locationDisabled: _this.data.locationDisabled,
        expired: _this.data.expired
      });
    }
  },

  setSubjectInput: function(event) {
    if (!this.guardEditable()) return;
    var inputStr = (event.detail && event.detail.value !== undefined) ? event.detail.value : event.detail;
    if (inputStr && inputStr.length > 0) {
      this.data.activityInfo.subject = util.trim(inputStr);
    } else {
      this.data.activityInfo.subject = '';
    }
  },

  setSUInput: function(event) {
    if (!this.guardEditable()) return;
    var inputStr = (event.detail && event.detail.value !== undefined) ? event.detail.value : event.detail;
    this.data.signUpMap = {
      content: (inputStr && inputStr.length > 0) ? util.trim(inputStr) : '',
      close: true
    };
  },

  setAFLInput: function(event) {
    if (!this.guardEditable()) return;
    var inputStr = (event.detail && event.detail.value !== undefined) ? event.detail.value : event.detail;
    this.data.askForLeaveMap = {
      content: (inputStr && inputStr.length > 0) ? util.trim(inputStr) : '',
      close: true
    };
  },

  resetSUMap: function (_this) {
    _this.data.signUpMap = {
      content: ''
    };
    _this.setData({
      fieldSUValue: '',
    });
  },

  resetAFLMap: function (_this) {
    _this.data.askForLeaveMap = {
      content: ''
    };
    _this.setData({
      fieldAFLValue: '',
    });
  },

  notify: function(tp, msg) {
    Notify({
      type: tp,
      message: msg,
      duration: 2000
    });
  },

  checkRequiredItem: function() {
    // 必须项判空操作
    if ('' === this.data.activityInfo.subject) {
      this.notify('danger', '请填写活动主题');
      return true;
    }
    if ('' === this.data.activityInfo.showTime) {
      this.notify('danger', '请选择日期和时间');
      return true;
    }
    if ('' === this.data.activityInfo.location.name &&
      '' === this.data.activityInfo.location.address) {
      this.notify('danger', '请选取活动位置');
      return true;
    }
    return false;
  },

  submitActivityInfo: function() {
    if (!this.guardEditable()) return;
    // 活动信息发布或者追加
    if (this.checkRequiredItem()) {
      return;
    }
    // 分场景：1）发布新活动；2）更新活动
    if (this.data.publishNewActivity) {
      this.addNewActivity();
    } else {
      this.updateActivityInfo();
    }
  },

  addNewActivity: function() {
    // 发布新的活动
    console.log("add activity info");
    if (!this.commitExpectedCount()) {
      return;
    }
    // 添加这场活动关联的openid
    if (-1 == this.data.activityInfo.referredOpenIds.indexOf(app.globalData.openid)) {
      this.data.activityInfo.referredOpenIds.push(app.globalData.openid);
    }
    // 如果有报名信息添加
    if (this.data.signUpMap != null && this.data.signUpMap.content != '') {
      this.data.activityInfo.signUpList.push(this.data.signUpMap);
    }
    // 如果有请假信息添加
    if (this.data.askForLeaveMap != null && this.data.askForLeaveMap.content != '') {
      this.data.activityInfo.askForLeaveList.push(this.data.askForLeaveMap);
    }
    this.data.activityInfo.updateTime = new Date().getTime();
    var that = this;
    var task = cloudActivities.isCloudReady()
      ? cloudActivities.create(this.data.activityInfo)
      : Promise.resolve(localActivities.saveLocalActivity(this.data.activityInfo));
    task.then(function (saved) {
      that.data.activityInfo = saved;
      that.data.activityId = saved._id;
      that.deleteNoneElementsInArray(that);
      that.setData({
        activityInfo: that.data.activityInfo,
        activityId: that.data.activityId
      });
      that.resetSUMap(that);
      that.resetAFLMap(that);
      that.notify('success', '发布活动成功');
      that.refreshListPage();
      that.delayToHomePage(that);
    }).catch(function (err) {
      that.notify('warning', '发布失败：' + (err && err.message ? err.message : '请重试'));
    });
  },

  delayToHomePage: function(_this) {
    // 本地保存即时完成，直接返回活动页
    _this.toListPage();
  },

  updateActivityInfo: function(e) {
    if (!this.guardEditable()) return;
    // 带事件参数的入口来自报名/请假输入框与名称备注快捷填入
    var tagId = e && e.target ? e.target.id : (e && e.currentTarget ? e.currentTarget.id : '');
    if ('signUp' === tagId || 'askForLeave' === tagId) {
      this.addLocalName(tagId);
      return;
    }
    if (this.data.publishNewActivity) {
      console.log('input SU or AFL data');
      return;
    }
    if (!this.data.publisher) {
      this.notify('warning', '仅可编辑本地活动');
      return;
    }
    // 更新活动基本信息并保存到本地
    if (!this.commitExpectedCount()) {
      return;
    }
    if (-1 == this.data.activityInfo.referredOpenIds.indexOf(app.globalData.openid)) {
      this.data.activityInfo.referredOpenIds.push(app.globalData.openid);
    }
    var _this = this;
    this.data.activityInfo.updateTime = new Date().getTime();
    var task = cloudActivities.isCloudReady()
      ? cloudActivities.update(this.data.activityInfo)
      : Promise.resolve(localActivities.saveLocalActivity(this.data.activityInfo));
    task.then(function (saved) {
      _this.data.activityInfo = saved;
      _this.data.activityId = saved._id;
      _this.deleteNoneElementsInArray(_this);
      _this.setData({
        activityInfo: _this.data.activityInfo,
        activityId: _this.data.activityId
      });
      _this.resetSUMap(_this);
      _this.resetAFLMap(_this);
      _this.notify('success', '活动已保存');
      _this.refreshListPage();
      _this.delayToHomePage(_this);
    }).catch(function (err) {
      _this.notify('warning', '保存失败：' + (err && err.message ? err.message : '请重试'));
    });
  },

  // 本地参与名单/请假名单：按姓名去重，写入本地活动
  addLocalName: function(tagId) {
    if (!this.guardEditable()) return;
    var isSignUp = ('signUp' === tagId);
    var map = isSignUp ? this.data.signUpMap : this.data.askForLeaveMap;
    var name = (map && map.content || '').trim();
    if (!name) {
      return;
    }
    var listKey = isSignUp ? 'signUpList' : 'askForLeaveList';
    var otherKey = isSignUp ? 'askForLeaveList' : 'signUpList';
    var list = this.data.activityInfo[listKey] || [];
    for (let i = 0; i < list.length; i++) {
      if (list[i] && list[i].content === name) {
        this.notify('warning', name + (isSignUp ? '已报名' : '已请假'));
        if (isSignUp) { this.resetSUMap(this); } else { this.resetAFLMap(this); }
        return;
      }
    }
    var that = this;
    var task;
    if (cloudActivities.isCloudReady()) {
      task = isSignUp
        ? cloudActivities.signUp(this.data.activityId, name)
        : cloudActivities.askForLeave(this.data.activityId, name);
    } else {
      list.push({ content: name, close: true });
      this.data.activityInfo[listKey] = list;
      this.data.activityInfo[otherKey] = (this.data.activityInfo[otherKey] || []).filter(function (item) {
        return !item || item.content !== name;
      });
      if (-1 == this.data.activityInfo.referredOpenIds.indexOf(app.globalData.openid)) {
        this.data.activityInfo.referredOpenIds.push(app.globalData.openid);
      }
      this.data.activityInfo.updateTime = new Date().getTime();
      task = Promise.resolve(localActivities.saveLocalActivity(this.data.activityInfo));
    }
    task.then(function (saved) {
      that.data.activityInfo = saved;
      that.data.activityId = saved._id;
      that.deleteNoneElementsInArray(that);
      that.setData({
        activityInfo: that.data.activityInfo,
        activityId: that.data.activityId
      });
      that.resetSUMap(that);
      that.resetAFLMap(that);
      that.notify('success', name + (isSignUp ? '已加入报名名单' : '已加入请假名单'));
      that.refreshListPage();
    }).catch(function (err) {
      that.notify('warning', '操作失败：' + (err && err.message ? err.message : '请重试'));
    });
  },

  // 更新自己发布的活动可以使用数据库更新方式
  updateActivityInfoViaDB: function(_this, successCallback, completeCallback) {
    console.log("db update");
    _this.data.activityInfo.updateTime = new Date().getTime();
    db.collection(_this.data.dbName).doc(_this.data.activityId).update({
      data: {
        subject: _this.data.activityInfo.subject,
        time: _this.data.activityInfo.time,
        showTime: _this.data.activityInfo.showTime,
        duration: _this.data.activityInfo.duration,
        location: _this.data.activityInfo.location,
        askForLeaveList: _.set(_this.data.activityInfo.askForLeaveList),
        signUpList: _.set(_this.data.activityInfo.signUpList),
        updateTime: _this.data.activityInfo.updateTime,
        referredOpenIds: _.set(_this.data.activityInfo.referredOpenIds)
      },
      success: successCallback(),
      complete: completeCallback()
    });
  },

  // 更新别人发布的活动只能使用云函数更新方式
  updateActivityInfoViaCloud: function(_this, successCallback, completeCallback) {
    // 调用云函数更新
    console.log("cloud update");
    _this.data.activityInfo.updateTime = new Date().getTime();
    wx.cloud.callFunction({
      name: 'update_activity',
      data: {
        id: _this.data.activityId,
        signUpList: _this.data.activityInfo.signUpList,
        askForLeaveList: _this.data.activityInfo.askForLeaveList,
        updateTime: _this.data.activityInfo.updateTime,
        referredOpenIds: _this.data.activityInfo.referredOpenIds
      },
      success: successCallback(),
      complete: completeCallback()
    });
  },

  // 点击报名或者请假标签的删除按钮后触发
  onTagClose: function (e) {
    if (!this.guardEditable()) return;
    console.log(e);
    var that = this;
    Dialog.confirm({
      title: '提示',
      message: '确认是否取消？',
      zIndex: 999
    }).then(() => {
      var dataIndex = parseInt(e.currentTarget.dataset.index);
      var tagId = e.currentTarget.id;
      var listKey = ('signUp-tag' === tagId) ? 'signUpList' : 'askForLeaveList';
      var tagDeleteTip = ('signUp-tag' === tagId) ? '取消报名' : '取消请假';
      var list = that.data.activityInfo[listKey] || [];
      if (dataIndex >= 0 && dataIndex < list.length) {
        var member = list[dataIndex];
        var task;
        if (cloudActivities.isCloudReady()) {
          if (member && member.openid) {
            task = cloudActivities.removeMember(that.data.activityId, member.openid);
          } else {
            list.splice(dataIndex, 1);
            that.data.activityInfo[listKey] = list;
            that.data.activityInfo.updateTime = new Date().getTime();
            task = cloudActivities.update(that.data.activityInfo);
          }
        } else {
          list.splice(dataIndex, 1);
          that.data.activityInfo[listKey] = list;
          that.data.activityInfo.updateTime = new Date().getTime();
          task = Promise.resolve(localActivities.saveLocalActivity(that.data.activityInfo));
        }
        task.then(function (saved) {
          that.data.activityInfo = saved;
          that.data.activityId = saved._id;
          that.deleteNoneElementsInArray(that);
          that.setData({
            activityInfo: that.data.activityInfo,
            activityId: that.data.activityId
          });
          that.notify('success', tagDeleteTip + '成功');
          that.refreshListPage();
        }).catch(function (err) {
          that.notify('warning', tagDeleteTip + '失败：' + (err && err.message ? err.message : '请重试'));
        });
      }
    }).catch(() => {
      // on cancel
    });
  },

  deleteNoneElementsInArray: function(_this) {
    var activity = _this.data.activityInfo;
    _this.removeNoneElements(activity.signUpList);
    _this.removeNoneElements(activity.askForLeaveList);
    _this.removeNoneElements(activity.referredOpenIds);
    _this.data.activityInfo = activity;
  }, 

  removeNoneElements: function(array) {
    array.forEach(function (item, index, arr) {
      if (item == null) {
        arr.splice(index, 1);
      }
    });
  },

  refreshListPage: function () {
    var pages = getCurrentPages();
    if (pages.length >= 2) {
      var previousPage = pages[pages.length - 2];
      if (previousPage && previousPage.route === 'pages/activity/activity') {
        previousPage.onQuery(previousPage);
      }
    }
  },

  toListPage: function() {
    var page_url = '/pages/activity/activity';
    if (this.data.publisher) {
      var pages = getCurrentPages();
      if (pages.length >= 2) {
        // 本人小程序内跳转到首页
        wx.navigateBack({
          delta: 1,
          success: function() {}
        });
      } else {
        // 本人从卡片跳转到首页
        wx.switchTab({
          url: page_url,
          success: function() {}
        });
      }
    } else {
      // 非本人从卡片跳转到首页
      wx.switchTab({
        url: page_url,
        success: function() {}
      });
    }
  },

  /**
   * ================================================================
   * map相关的代码，使用页面变量currentLocation
   * ================================================================
   */
  getCurrentLocation: function(e) {
    var that = this;
    wx.getLocation({
      success: function(res) {
        console.log(res);
        that.data.currentLocation.longitude = res.longitude;
        that.data.currentLocation.latitude = res.latitude;
      },
      fail: function(res) {
        console.log(res);
      },
      complete: function(res) {
        var activityInfo = that.data.activityInfo;
        // 新建活动且开启「跟随常用位置」时，优先带出首个常用位置
        var preferredLocation = that.data.publishNewActivity
          ? localSettings.getDefaultVenueLocation() : null;
        activityInfo.location = preferredLocation || that.data.currentLocation;
        that.data.activityInfo = activityInfo;
        var markers = that.createMarkers(that.data.activityInfo.location);
        that.data.markers = markers;
        that.deleteNoneElementsInArray(that);
        that.setData({
          activityInfo: activityInfo,
          markers: that.data.markers
        });
      }
    })
  },

  openLocation: function(e) {
    var that = this;
    wx.openLocation({
      latitude: that.data.currentLocation.latitude,
      longitude: that.data.currentLocation.longitude,
    })
  },

  setLocation: function(_this, location) {
    console.log(location);
    _this.data.currentLocation.longitude = location.longitude;
    _this.data.currentLocation.latitude = location.latitude;
    _this.data.currentLocation.name = location.name;
    _this.data.currentLocation.address = location.address;
    var activityInfo = _this.data.activityInfo;
    activityInfo.location = _this.data.currentLocation;
    _this.data.activityInfo = activityInfo;
    var markers = _this.createMarkers(_this.data.activityInfo.location);
    _this.data.markers = markers;
    _this.deleteNoneElementsInArray(_this);
    _this.setData({
      activityInfo: activityInfo,
      markers: _this.data.markers
    });
  },

  createMarkers: function(location) {
    var markers = [{
      iconPath: "../../images/marker_01.png",
      id: 0,
      latitude: location.latitude,
      longitude: location.longitude,
      width: 24,
      height: 24
    }];
    return markers;
  },

  toLocationPage: function() {
    if (!this.guardEditable()) return;
    this.data.pendingLocationFromPicker = true;
    var page_url = '/pages/location/location?from=editActivity';
    wx.navigateTo({
      url: page_url,
    });
  },

  /**
   * ================================================================
   * timePicker相关的代码
   * ================================================================
   */
  showTimePicker() {
    if (!this.data.timeDisabled) {
      this.setData({
        showTimePickerFlag: true
      });
    }
  },

  onTimePickerCancel: function(event) {
    this.setData({
      showTimePickerFlag: false
    });
  },

  onTimePickerConfirm: function(event) {
    if (!this.guardEditable()) return;
    this.setData({
      showTimePickerFlag: false
    });
    const {
      detail,
      currentTarget
    } = event;
    this.data.activityInfo.time = detail;
    this.data.activityInfo.showTime = util.formatDate(new Date(detail), "yyyy-MM-dd hh:mm");
    this.deleteNoneElementsInArray(this);
    this.setData({
      activityInfo: this.data.activityInfo
    });
  },

  showDurationPicker: function() {
    if (!this.data.timeDisabled) {
      this.setData({
        showDurationPickerFlag: true
      });
    }
  },

  onDurationPickerCancel: function(event) {
    this.setData({
      showDurationPickerFlag: false
    });
  },

  onExpectedCountInput: function(event) {
    if (!this.guardEditable()) return;
    // 输入过程只更新独立字符串字段，不回填、不重置、不改动 activityInfo
    this.setData({
      expectedCountInput: event.detail.value
    });
  },

  // 保存时校验并写入非负整数（空则 0）
  commitExpectedCount: function() {
    var raw = (this.data.expectedCountInput || '').trim();
    if ('' === raw) {
      this.data.activityInfo.expectedCount = 0;
      this.setData({ expectedCountInput: '' });
      return true;
    }
    if (!/^\d+$/.test(raw)) {
      this.notify('warning', '参与人数需为非负整数');
      return false;
    }
    var count = parseInt(raw, 10);
    if (count > 100) {
      this.notify('warning', '参与人数最多 100 人');
      return false;
    }
    this.data.activityInfo.expectedCount = count;
    this.setData({ expectedCountInput: (count > 0) ? String(count) : '' });
    return true;
  },

  onDurationPickerConfirm: function(event) {
    if (!this.guardEditable()) return;
    this.setData({
      showDurationPickerFlag: false
    });
    const {
      detail,
      currentTarget
    } = event;
    this.data.activityInfo.duration = detail.value;
    this.deleteNoneElementsInArray(this);
    this.setData({
      activityInfo: this.data.activityInfo
    });
  },

  /**
   * ================================================================
   * canvas绘制图片相关的代码
   * ================================================================
   */
  //绘制canvas图片
  drawShareImage: function() {
    //创建一个canvas对象
    const ctx = wx.createCanvasContext('shareBox', this);
    //绘制画布，并在回调中获取画布文件的临时路径
    var that = this;
    var width = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()).windowWidth;
    ctx.draw(true, function() {
      wx.canvasToTempFilePath({
        x: 20,
        y: 100,
        width: width - 40,
        height: 200,
        canvasId: 'shareBox',
        success(res) {
          console.log(res)
          if (res.tempFilePath) {
            that.data.sharePicUrl = res.tempFilePath;
            // 将绘制的图片缓存
            wx.setStorageSync(app.globalData.sharePicUrlKey, res.tempFilePath);
          }
        }
      });
    });
  },
  //绘制图片封装
  drawImage: function(ctx, url, x, y, w, h) {
    var scale = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()).windowWidth / 375;
    ctx.drawImage(url, x * scale, y * scale, w * scale, h * scale);
  },

  /**
   * ================================================================
   * 订阅消息相关的代码
   * ================================================================
   */
  showAuthMsgBtn: function(_this) {
    _this.setData({
      hideAuthMsgBtnFlag: _this.data.hideAuthMsgBtnFlag
    });
  },

  hideAuthMsgBtn: function (_this) {
    _this.setData({
      hideAuthMsgBtnFlag: _this.data.hideAuthMsgBtnFlag
    });
  },

  switchAuthMsgBtn: function(_this, state) {
    if (state) {
      _this.hideAuthMsgBtn(_this);
    } else {
      _this.showAuthMsgBtn(_this);
    }
  },

  onUserAuthMsg: function () {
    // 获取用户对订阅消息的授权
    var that = this;
    wx.requestSubscribeMessage({
      tmplIds: ['9pBjK8fdwRqcjTXBvgL7ueMpQnSiq_xvw8caYB08hTg'],
      success: function (res) {
        console.log(res);
        var all_attribute_value = util.get_object_all_attribute(res);
        var state = false;
        for (let i = 0; i < all_attribute_value.length; i++) {
          let result = all_attribute_value[i];
          if (result == 'accept') {
            console.log('已授权接收订阅消息');
            that.notify('success', '已成功订阅一次通知消息');
            state = true;
            break;
          } else if (result == 'reject') {
            console.log('已拒绝接收订阅消息');
            that.notify('warning', '拒绝后将接收不到报名进展消息');
            state = false;
            break;
          }
        }
        that.data.hideAuthMsgBtnFlag = state;
        that.updateAuthRecord(that, state, true);
      },
      fail: function (res) {
        console.log('授权订阅消息失败');
        console.log(res);
        that.notify('warning', '通知消息订阅失败');
      },
      complete: function (res) {
        console.log('完成订阅消息的授权');
      },
    });
  },

  queryAuthRecord: function (_this) {
    console.log("query auth record");
    db.collection("authorizations").where({
      _openid: app.globalData.openid
    }).get({
      success: function (res) {
        console.log(res);
        if (res.data.length > 0) {
          _this.data.hideAuthMsgBtnFlag = res.data[0].state;
          _this.switchAuthMsgBtn(_this, res.data[0].state);
        } else {
          // 该用户没有授权记录
          _this.data.hideAuthMsgBtnFlag = false;
          _this.storeAuthRecord(_this, false, true);
        }
      },
      fail: function (res) {
        console.log(res);
      }
    });
  },

  storeAuthRecord: function (_this, state, resetUI) {
    console.log("store auth record");
    db.collection("authorizations").add({
      data: {
        state: state
      },
      success: function (res) {
        console.log(res);
        if (resetUI) {
          _this.switchAuthMsgBtn(_this, state);
        }
      }
    });
  },

  updateAuthRecord: function (_this, state, resetUI) {
    console.log("update auth record");
    db.collection("authorizations").where({
      _openid: app.globalData.openid
    }).update({
      data: {
        state: state
      },
      success: function (res) {
        console.log(res);
        if (resetUI) {
          _this.switchAuthMsgBtn(_this, state);
        }
      }
    });
  },

  sendTemplateUpdateMsg: function (_this, detail) {
    // 调用云函数发送订阅消息
    console.log("send template update message");
    for(let i = 0; i < _this.data.activityInfo.referredOpenIds.length; i++) {
      let openid = _this.data.activityInfo.referredOpenIds[i];
      // 只发送给除自己之外的参与者
      if (openid != app.globalData.openid) {
        var other_openid = openid;
        wx.cloud.callFunction({
          name: 'send_template_update',
          data: {
            openid: other_openid,
            page: "/pages/editActivity/editActivity",
            parameter: "?id="+_this.data.activityId,
            subject: util.getSubStrBylen(_this.data.activityInfo.subject, 17),
            showTime: _this.data.activityInfo.showTime,
            detail: detail,
            signUpCount: _this.data.activityInfo.signUpList.length,
            position: util.getSubStrBylen(_this.data.activityInfo.location.name, 17)
          },
          success: function(res) {
            // 更改别人的订阅消息状态, 需要调用云函数
            console.log("update the other user's auth record by cloud funtion");
            wx.cloud.callFunction({
              name: 'update_auth',
              data: {
                openid: other_openid,
                state: false
              },
              success: function(res) {
                console.log(res);
              }
            });
          }
        });
      }
    }
  },

  /**
   * ================================================================
   * 名称备注相关的代码
   * ================================================================
   */
  queryNoteRecord: function (_this) {
    console.log("query note record");
    _this.data.nameNote = wx.getStorageSync(app.globalData.noteKey) || '';
  },

  inputNameNote: function (e) {
    if (!this.guardEditable()) return;
    if (this.data.nameNote.length === 0) {
      // 提示用户去设置名称备注
      var that = this;
      Dialog.confirm({
        title: '提示',
        message: '还没有设置名称备注，去设置？',
        zIndex: 999
      }).then(() => {
        // on confirm
        that.toNotePage();
      }).catch(() => {
        // on cancel
        that.notify('warning', '请稍后在[我的->我的备注]中设置');
      });
      return;
    }

    if (e) {
      var tagId = e.target.id;
      if ("signUp" == tagId) { 
        this.data.signUpMap = {
          content: this.data.nameNote,
          close: true
        };
        this.setData({
          fieldSUValue: this.data.nameNote
        });
        this.resetAFLMap(this);

        // 延迟0.5秒自动提交
        var that = this;
        setTimeout(function () {
          that.updateActivityInfo(e);
        }, 500);
      } else if ("askForLeave" == tagId) {
        this.data.askForLeaveMap = {
          content: this.data.nameNote,
          close: true
        };
        this.setData({
          fieldAFLValue: this.data.nameNote
        });
        this.resetSUMap(this);

        // 延迟0.5秒自动提交
        var that = this;
        setTimeout(function () {
          that.updateActivityInfo(e);
        }, 500);
      }
    }
  },

  toNotePage: function () {
    var page_url = '/pages/note/note?from=editActivity';
    wx.navigateTo({
      url: page_url,
    });
  },
})