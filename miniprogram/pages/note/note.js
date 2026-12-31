const app = getApp();
var util = require('../../common-js/util.js');
var cloudUserSettings = require('../../common-js/cloudUserSettings.js');
const db = app.globalData.db || {};

import Notify from '../../miniprogram_npm/@vant/weapp/notify/notify';

Page({

  data: {
    nameNote: '',
    previousPage: '',
    saving: false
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
    // 输入过程中保留原样（允许姓名中的空格），只在保存时 trim
    var nameNote = (inputStr && inputStr.length > 0) ? String(inputStr) : '';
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

  // 把最新备注同步给来源页，避免返回后仍用旧名字报名
  notifyPreviousPage: function (note) {
    var from = this.data.previousPage;
    if (from !== 'mine' && from !== 'editActivity') return;
    var pages = getCurrentPages();
    if (pages.length < 2) return;
    var prevPage = pages[pages.length - 2];
    if (!prevPage) return;
    // 我的页无备注时展示占位文案；编辑页必须置空，否则「+ 我报名」仍会用已删除的旧名字
    prevPage.data.nameNote = (from === 'mine') ? (note || '我的备注') : (note || '');
    if (typeof prevPage.queryNoteRecord === 'function') {
      try { prevPage.queryNoteRecord(prevPage); } catch (err) {
        console.warn('refresh previous page note failed:', err);
      }
    }
  },

  saveAndNaviback: function() {
    if (this.data.saving) return;
    var note = util.trim(this.data.nameNote);
    if ('' === note) {
      this.notify('danger', '请填写名称备注');
      return;
    }
    if (note.length > 20) {
      this.notify('danger', '备注不能超过 20 个字或字符');
      return;
    }

    const that = this;
    this.setData({ saving: true });
    cloudUserSettings.saveField('nameNote', note).then(function () {
      that.setData({ saving: false });
      that.notifyPreviousPage(note);
      wx.navigateBack({ delta: 1 });
    }).catch(function (err) {
      that.setData({ saving: false });
      console.warn('save name note failed:', err);
      that.notify('danger', (err && err.message) || '保存失败，请重试');
    });
  },

  deleteAndNaviback: function () {
    if (this.data.saving) return;
    const that = this;
    this.setData({ saving: true });
    cloudUserSettings.saveField('nameNote', '').then(function () {
      that.setData({ saving: false });
      that.data.nameNote = '';
      that.notifyPreviousPage('');
      wx.navigateBack({ delta: 1 });
    }).catch(function (err) {
      that.setData({ saving: false });
      console.warn('delete name note failed:', err);
      that.notify('danger', (err && err.message) || '删除失败，请重试');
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
