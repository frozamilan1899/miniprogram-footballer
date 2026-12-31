const localSettings = require('../../common-js/localSettings.js');
const cloudUserSettings = require('../../common-js/cloudUserSettings.js');

const DURATION_OPTIONS = ['30', '60', '90', '120', '150', '180'];
const VENUE_OPTIONS = ['不设置', '跟随常用位置'];

Page({
  data: {
    defaultDuration: '120',
    durationText: '120 分钟',
    defaultExpectedCount: 0,
    expectedCountText: '未设置',
    useFirstLocationAsDefault: false,
    venueText: '不设置',
    locationCount: 0,
    saving: false
  },

  onLoad: function () {
    this.loadPreferences();
  },

  onShow: function () {
    this.loadPreferences();
  },

  loadPreferences: function () {
    const prefs = localSettings.getPreferences();
    const locations = wx.getStorageSync('footballer_locations');
    const locationCount = Array.isArray(locations) ? locations.length : 0;
    this.setData({
      defaultDuration: prefs.defaultDuration,
      durationText: prefs.defaultDuration + ' 分钟',
      defaultExpectedCount: prefs.defaultExpectedCount,
      expectedCountText: prefs.defaultExpectedCount > 0 ? String(prefs.defaultExpectedCount) + ' 人' : '未设置',
      useFirstLocationAsDefault: !!prefs.useFirstLocationAsDefault,
      venueText: prefs.useFirstLocationAsDefault ? '跟随常用位置' : '不设置',
      locationCount: locationCount
    });
  },

  chooseDuration: function () {
    const that = this;
    const itemList = DURATION_OPTIONS.map(function (d) { return d + ' 分钟'; });
    const selectedIndex = Math.max(0, DURATION_OPTIONS.indexOf(this.data.defaultDuration));
    wx.showActionSheet({
      itemList: itemList,
      success: function (res) {
        const duration = DURATION_OPTIONS[res.tapIndex];
        that.setData({
          defaultDuration: duration,
          durationText: duration + ' 分钟'
        });
      },
      fail: function () {}
    });
  },

  chooseExpectedCount: function () {
    const that = this;
    wx.showModal({
      title: '默认参与人数',
      editable: true,
      placeholderText: '输入 0-100，留空为不设置',
      content: this.data.defaultExpectedCount > 0 ? String(this.data.defaultExpectedCount) : '',
      success: function (res) {
        if (!res.confirm) return;
        const raw = (res.content || '').trim();
        if (raw === '' || raw === '0') {
          that.setData({ defaultExpectedCount: 0, expectedCountText: '未设置' });
          return;
        }
        const count = parseInt(raw, 10);
        if (!/^\d+$/.test(raw) || isNaN(count) || count < 0 || count > 100) {
          wx.showToast({ title: '参与人数需为 0-100 的整数', icon: 'none' });
          return;
        }
        that.setData({ defaultExpectedCount: count, expectedCountText: count + ' 人' });
      }
    });
  },

  chooseVenue: function () {
    const that = this;
    wx.showActionSheet({
      itemList: VENUE_OPTIONS,
      success: function (res) {
        const useFirst = res.tapIndex === 1;
        if (useFirst && that.data.locationCount === 0) {
          wx.showToast({ title: '请先添加常用位置', icon: 'none' });
          return;
        }
        that.setData({
          useFirstLocationAsDefault: useFirst,
          venueText: useFirst ? '跟随常用位置' : '不设置'
        });
      },
      fail: function () {}
    });
  },

  savePreferences: function () {
    if (this.data.saving) return;
    const prefs = {
      defaultDuration: this.data.defaultDuration,
      defaultExpectedCount: this.data.defaultExpectedCount,
      useFirstLocationAsDefault: this.data.useFirstLocationAsDefault
    };
    this.setData({ saving: true });
    cloudUserSettings.saveField('preferences', prefs).then(function () {
      wx.showToast({ title: '设置已保存', icon: 'success' });
      setTimeout(function () {
        wx.navigateBack({ delta: 1 });
      }, 300);
    }).catch(function (err) {
      console.warn('save preferences failed:', err);
      wx.showToast({ title: '保存失败，请重试', icon: 'none' });
      this.setData({ saving: false });
    }.bind(this));
  }
});
