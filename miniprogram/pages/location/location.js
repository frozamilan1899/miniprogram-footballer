const app = getApp();
var cloudUserSettings = require('../../common-js/cloudUserSettings.js');
var navigation = require('../../common-js/navigation.js');

import Notify from '../../miniprogram_npm/@vant/weapp/notify/notify';

Page({

  data: {
    locations: [],
    previousPage: '',
    saving: false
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
    this.data.previousPage = '';
    this.data.saving = false;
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

    var dataIndex = parseInt(e.currentTarget.dataset.index);
    var location = this.data.locations[dataIndex];
    if (!location) {
      this.notify('warning', '未找到该常用位置');
      return;
    }
    if ('editActivity' === this.data.previousPage) {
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
      navigation.openNavigation(location.location);
    }
  },

  resetLocationList: function(_this) {
    _this.queryLocationRecord(_this);
  },

  // 场地只能地图选点：名称与地址直接采用地图返回结果，不再提供任何手输字段
  chooseLocation: function () {
    var that = this;
    if (this.data.saving) return;
    wx.chooseLocation({
      success: function (res) {
        that.savePickedLocation({
          longitude: Number(res.longitude) || 0,
          latitude: Number(res.latitude) || 0,
          name: String(res.name || '').trim().slice(0, 40),
          address: String(res.address || '').trim().slice(0, 80)
        });
      },
      fail: function (res) {
        console.log(res);
        // 用户主动取消选点不是调用失败：errMsg 形如 chooseLocation:fail cancel
        var errMsg = String((res && res.errMsg) || '');
        if (errMsg.toLowerCase().indexOf('cancel') !== -1) return;
        that.notify('warning', '无法调起地图选点，请检查定位授权后重试');
      }
    })
  },

  // 云端保存成功后才落本地（saveField 内部写本地缓存），避免云端失败后被下次同步覆盖
  savePickedLocation: function (pick) {
    var that = this;
    if (this.data.saving) return;
    if (!pick || !pick.name) {
      this.notify('warning', '未获取到场地名称，请重新选点');
      return;
    }
    var rawLocations = wx.getStorageSync(app.globalData.locationsKey) || [];
    // 与云端 userSettings.cleanLocations 口径一致：先过滤无效项再截断到 50 条，本地不同步超限
    var locations = rawLocations.filter(function (item) {
      return item && item.location && item.location.name;
    }).slice(0, 50);
    if (locations.length >= 50) {
      this.notify('warning', '常用位置最多 50 个，请先删除后再添加');
      return;
    }
    var next = locations.concat([{
      _id: 'loc_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8),
      location: {
        longitude: pick.longitude,
        latitude: pick.latitude,
        name: pick.name,
        court: '',
        address: pick.address || ''
      }
    }]);
    this.setData({ saving: true });
    wx.showLoading({ title: '保存中' });
    cloudUserSettings.saveField('locations', next).then(function () {
      wx.hideLoading();
      that.setData({ saving: false });
      that.notify('primary', '位置添加成功');
      that.resetLocationList(that);
    }).catch(function (err) {
      wx.hideLoading();
      that.setData({ saving: false });
      console.warn('save location failed:', err);
      that.notify('warning', (err && err.message) || '添加失败，请重试');
    });
  },

  queryLocationRecord: function (_this) {
    console.log("query location record");
    _this.data.locations = wx.getStorageSync(app.globalData.locationsKey) || [];
    _this.setData({
      locations: _this.data.locations
    });
  },

  // 同样先云端成功再落本地；失败时本地列表保持不变
  deleteLocationRecord: function (_this, dataIndex, resetUI, instance) {
    console.log("delete location record");
    var locations = wx.getStorageSync(app.globalData.locationsKey) || [];
    if (!(dataIndex >= 0 && dataIndex < locations.length)) {
      if (instance) instance.close();
      return;
    }
    var next = locations.filter(function (item, index) {
      return index !== dataIndex;
    });
    wx.showLoading({ title: '删除中' });
    cloudUserSettings.saveField('locations', next).then(function () {
      wx.hideLoading();
      _this.notify('primary', '位置删除成功');
      if (resetUI) {
        _this.resetLocationList(_this);
      }
      if (instance) instance.close();
    }).catch(function (err) {
      wx.hideLoading();
      console.warn('delete location failed:', err);
      _this.notify('warning', (err && err.message) || '删除失败，请重试');
      if (instance) instance.close();
    });
  },
})
