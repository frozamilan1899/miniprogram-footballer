const app = getApp();
const db = app.globalData.db || {};
const cloudUserSettings = require('../../common-js/cloudUserSettings.js');
const navigation = require('../../common-js/navigation.js');
const userLocation = require('../../common-js/userLocation.js');
const defaultCoordinate = userLocation.getFallbackCoordinate();

import Notify from '../../miniprogram_npm/@vant/weapp/notify/notify';

Page({

  data: {
    locations:[],
    location: {
      longitude: defaultCoordinate.longitude,
      latitude: defaultCoordinate.latitude,
      name: '',
      address: ''
    },
    previousPage: '',
    showManualForm: false,
    formSource: 'manual',
    formTitle: '手动填写场地',
    pendingMapLocation: null,
    manualName: '',
    manualCourt: '',
    manualAddress: ''
  },

  onLoad: function (options) {
    if ('from' in options) {
      this.data.previousPage = options.from;
      this.setData({
        previousPage: options.from
      });
    }
    this.queryLocationRecord(this);
  },

  onUnload: function () {
    this.data.locations = [];
    this.data.location = {}
    this.data.previousPage = '';
    this.data.showManualForm = false;
    this.data.formSource = 'manual';
    this.data.formTitle = '手动填写场地';
    this.data.pendingMapLocation = null;
    this.data.manualName = '';
    this.data.manualCourt = '';
    this.data.manualAddress = '';
  },

  onPullDownRefresh: function () {
    this.queryLocationRecord(this);
    wx.stopPullDownRefresh();
  },

  notify: function (tp, msg) {
    Notify({
      type: tp,
      message: msg,
      duration: 2000
    });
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
        this.deleteLocationRecord(this, dataIndex, true, instance);
        break;
    }
  },

  toPreviousPage: function(e) {
    console.log(e);
    if ('right' === e.detail) return;
    if ('left' === e.detail) return;
    if ('outside' === e.detail) return;

    if ('editActivity' === this.data.previousPage) {
      var dataIndex = parseInt(e.currentTarget.dataset.index);
      var location = this.data.locations[dataIndex];
      if (!location) {
        this.notify('warning', '未找到该常用位置');
        return;
      }
      let pages = getCurrentPages();
      if (pages.length >= 2) {
        let prevPage = pages[pages.length - 2];
        prevPage.setData({
          location: location.location,
        });
      }
      // 延迟0.5秒返回
      setTimeout(() => {
        wx.navigateBack({
          delta: 1
        })
      }, 500);
    } else {
      var dataIndex = parseInt(e.currentTarget.dataset.index);
      var location = this.data.locations[dataIndex];
      if (!location) {
        this.notify('warning', '未找到该常用位置');
        return;
      }
      navigation.openNavigation(location.location);
    }
  },

  resetLocationList: function(_this) {
    _this.queryLocationRecord(_this);
  },

  chooseLocation: function (e) {
    var that = this;
    wx.chooseLocation({
      success: function (res) {
        console.log(res);
        // 地图选点先带出场地的名称/地址/坐标，展开表单让用户补填「球场细分」后再入库
        that.setData({
          showManualForm: true,
          formSource: 'map',
          formTitle: '地图已选点，可补充球场细分',
          pendingMapLocation: {
            longitude: res.longitude,
            latitude: res.latitude,
            name: res.name || '',
            address: res.address || ''
          },
          manualName: res.name || '',
          manualCourt: '',
          manualAddress: res.address || ''
        });
      },
      fail: function (res) {
        console.log(res);
        that.notify('warning', '无法调起地图选点，已展开手动填写');
        that.setData({
          showManualForm: true,
          formSource: 'manual',
          formTitle: '手动填写场地',
          pendingMapLocation: null
        });
      }
    })
  },

  toggleManualForm: function () {
    var show = !this.data.showManualForm;
    this.setData({
      showManualForm: show,
      formSource: 'manual',
      formTitle: '手动填写场地',
      pendingMapLocation: null,
      manualName: '',
      manualCourt: '',
      manualAddress: ''
    });
  },

  onManualNameInput: function (e) {
    this.data.manualName = e.detail.value;
  },

  onManualCourtInput: function (e) {
    this.data.manualCourt = e.detail.value;
  },

  onManualAddressInput: function (e) {
    this.data.manualAddress = e.detail.value;
  },

  cancelManualForm: function () {
    this.setData({
      showManualForm: false,
      formSource: 'manual',
      formTitle: '手动填写场地',
      pendingMapLocation: null,
      manualName: '',
      manualCourt: '',
      manualAddress: ''
    });
  },

  saveManualLocation: function () {
    var name = (this.data.manualName || '').trim();
    var court = (this.data.manualCourt || '').trim().slice(0, 20);
    var address = (this.data.manualAddress || '').trim();
    if (!name) {
      this.notify('warning', '请填写场地名称');
      return;
    }
    var mapPick = (this.data.formSource === 'map') ? this.data.pendingMapLocation : null;
    var fallback = mapPick ? null : userLocation.getFallbackCoordinate();
    var location = {
      longitude: mapPick ? mapPick.longitude : fallback.longitude,
      latitude: mapPick ? mapPick.latitude : fallback.latitude,
      name: name,
      court: court,
      address: address
    };
    this.storeLocationRecord(this, location, true);
    this.setData({
      showManualForm: false,
      formSource: 'manual',
      formTitle: '手动填写场地',
      pendingMapLocation: null,
      manualName: '',
      manualCourt: '',
      manualAddress: ''
    });
  },

  queryLocationRecord: function (_this) {
    console.log("query location record");
    _this.data.locations = wx.getStorageSync(app.globalData.locationsKey) || [];
    _this.setData({
      locations: _this.data.locations
    });
  },

  storeLocationRecord: function (_this, location, resetUI) {
    console.log("store location record");
    var locations = wx.getStorageSync(app.globalData.locationsKey) || [];
    locations.push({
      _id: 'loc_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8),
      location: Object.assign({}, location, {
        court: String(location.court || '').trim().slice(0, 20)
      })
    });
    wx.setStorageSync(app.globalData.locationsKey, locations);
    cloudUserSettings.saveField('locations', locations);
    _this.notify('primary', '位置添加成功');
    if (resetUI) {
      _this.resetLocationList(_this);
    }
  },

  updateLocationRecord: function (_this, location, resetUI) {
    console.log("update location record");
    var locations = wx.getStorageSync(app.globalData.locationsKey) || [];
    if (locations.length > 0) {
      locations[0].location = location;
      wx.setStorageSync(app.globalData.locationsKey, locations);
      cloudUserSettings.saveField('locations', locations);
    }
    if (resetUI) {
      _this.resetLocationList(_this);
    }
  },

  deleteLocationRecord: function (_this, dataIndex, resetUI, instance) {
    console.log("delete location record");
    var locations = wx.getStorageSync(app.globalData.locationsKey) || [];
    if (dataIndex >= 0 && dataIndex < locations.length) {
      locations.splice(dataIndex, 1);
      wx.setStorageSync(app.globalData.locationsKey, locations);
      cloudUserSettings.saveField('locations', locations);
    }
    _this.notify('primary', '位置删除成功');
    if (resetUI) {
      _this.resetLocationList(_this);
    }
    if (instance) {
      instance.close();
    }
  },
})
