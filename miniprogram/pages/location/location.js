const app = getApp();
var cloudUserSettings = require('../../common-js/cloudUserSettings.js');
var navigation = require('../../common-js/navigation.js');

import Notify from '../../miniprogram_npm/@vant/weapp/notify/notify';

Page({

  data: {
    locations: [],
    previousPage: '',
    // 地图选点后展开的补填表单：可修改名称/地址并补充「球场细分」
    showPickForm: false,
    pendingMapLocation: null,
    pickName: '',
    pickCourt: '',
    pickAddress: '',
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
    this.data.showPickForm = false;
    this.data.pendingMapLocation = null;
    this.data.pickName = '';
    this.data.pickCourt = '';
    this.data.pickAddress = '';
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

  // 场地只能在地图上选点：带出名称/地址/坐标，展开表单补填「球场细分」后再入库
  chooseLocation: function () {
    var that = this;
    if (this.data.saving) return;
    wx.chooseLocation({
      success: function (res) {
        console.log(res);
        that.setData({
          showPickForm: true,
          pendingMapLocation: {
            longitude: res.longitude,
            latitude: res.latitude,
            name: res.name || '',
            address: res.address || ''
          },
          pickName: res.name || '',
          pickCourt: '',
          pickAddress: res.address || ''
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

  onPickNameInput: function (e) {
    this.data.pickName = e.detail.value;
  },

  onPickCourtInput: function (e) {
    this.data.pickCourt = e.detail.value;
  },

  onPickAddressInput: function (e) {
    this.data.pickAddress = e.detail.value;
  },

  cancelPickForm: function () {
    if (this.data.saving) return;
    this.setData({
      showPickForm: false,
      pendingMapLocation: null,
      pickName: '',
      pickCourt: '',
      pickAddress: ''
    });
  },

  // 云端保存成功后才落本地（saveField 内部写本地缓存），避免云端失败后被下次同步覆盖
  savePickedLocation: function () {
    var that = this;
    if (this.data.saving) return;
    var name = (this.data.pickName || '').trim();
    var court = (this.data.pickCourt || '').trim().slice(0, 20);
    var address = (this.data.pickAddress || '').trim();
    var pick = this.data.pendingMapLocation;
    if (!pick) {
      this.notify('warning', '请先在地图上选点');
      return;
    }
    if (!name) {
      this.notify('warning', '请填写场地名称');
      return;
    }
    var locations = wx.getStorageSync(app.globalData.locationsKey) || [];
    var next = locations.concat([{
      _id: 'loc_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8),
      location: {
        longitude: pick.longitude,
        latitude: pick.latitude,
        name: name,
        court: court,
        address: address
      }
    }]);
    this.setData({ saving: true });
    wx.showLoading({ title: '保存中' });
    cloudUserSettings.saveField('locations', next).then(function () {
      wx.hideLoading();
      that.setData({
        saving: false,
        showPickForm: false,
        pendingMapLocation: null,
        pickName: '',
        pickCourt: '',
        pickAddress: ''
      });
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
