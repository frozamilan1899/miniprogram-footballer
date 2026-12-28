const app = getApp();
var util = require('../../common-js/util.js');
var cloudUserSettings = require('../../common-js/cloudUserSettings.js');
const db = app.globalData.db || {};

import Notify from '../../miniprogram_npm/@vant/weapp/notify/notify';

Page({

  data: {
    nameNote: '',
    previousPage: ''
  },

  onLoad: function (options) {
    if ('from' in options) {
      this.data.previousPage = options.from;
    }
    this.queryNoteRecord(this);
  },

  onUnload: function () {
    this.data.nameNote = '';
    this.data.previousPage = '';
  },

  setNameNoteInput: function (event) {
    var inputStr = event.detail && event.detail.value !== undefined ? event.detail.value : event.detail;
    var nameNote = (inputStr && inputStr.length > 0) ? util.trim(inputStr) : '';
    if (nameNote.length > 20) {
      this.notify('danger', '备注不能超过 20 个字或字符');
      var old = this.data.nameNote;
      this.data.nameNote = old;
      this.setData({ nameNote: '' });
      this.setData({ nameNote: old });
      return;
    }
    this.data.nameNote = nameNote;
    this.setData({
      nameNote: nameNote
    });
  },

  queryNoteRecord: function (_this) {
    console.log("query note record");
    _this.data.nameNote = wx.getStorageSync(app.globalData.noteKey) || '';
    _this.setData({
      nameNote: _this.data.nameNote
    });
  },

  saveAndNaviback: function() {
    if ('' === this.data.nameNote) {
      this.notify('danger', '请填写名称备注');
      return;
    }
    if (this.data.nameNote.length > 20) {
      this.notify('danger', '备注不能超过 20 个字或字符');
      return;
    }

    cloudUserSettings.saveField('nameNote', this.data.nameNote);
    if ('editActivity' == this.data.previousPage || 'mine' == this.data.previousPage) {
      let pages = getCurrentPages();
      if (pages.length >= 2) {
        let prevPage = pages[pages.length - 2];
        prevPage.data.nameNote = this.data.nameNote;
      }
    }
    wx.navigateBack({
      delta: 1
    });
  },

  deleteAndNaviback: function () {
    cloudUserSettings.saveField('nameNote', '');
    this.data.nameNote = '';
    if ('mine' == this.data.previousPage) {
      let pages = getCurrentPages();
      if (pages.length >= 2) {
        let prevPage = pages[pages.length - 2];
        prevPage.data.nameNote = '我的备注';
      }
    }
    wx.navigateBack({
      delta: 1
    });
  },

  notify: function(tp, msg) {
    Notify({
      type: tp,
      message: msg,
      duration: 2000
    });
  },
})
