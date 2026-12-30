const app = getApp();
const db = app.globalData.db || {};
const _ = db.command || {};
var localActivities = require('../../common-js/localActivities.js');
var cloudActivities = require('../../common-js/cloudActivities.js');
var util = require('../../common-js/util.js');
var userLocation = require('../../common-js/userLocation.js');

import Notify from '../../miniprogram_npm/@vant/weapp/notify/notify';
import Dialog from '../../miniprogram_npm/@vant/weapp/dialog/dialog';

Page({

  data: {
    dbName: "activities",
    avatarDbName: "avatars",
    openid: '',
    activities: [],
    visibleActivities: [],
    visibleCount: 20,
    hasMoreActivities: false,
    activeCount: 0,
    dataLoaded: false,
    // 分页并发保护：同一时刻只允许一个请求在途，replace 请求可抢占旧请求
    loading: false,
    requestSeq: 0,
    // 已从服务端消费掉的条数，作为下一页 skip（去重后列表长度可能小于它）
    loadedCount: 0,
    // 冷启动是否已做过一次全量缓存同步
    fullSynced: false,
    avatarUrl: '',
    nameNote: '',
    swipeAction: ''
  },

  onLoad: function (options) {
    console.log('activity page onLoad');
    // D2：首页胶囊收敛，只从具体活动页转发
    wx.hideShareMenu({});

    if (app.globalData.openid != null && app.globalData.openid != '') {
      this.data.openid = app.globalData.openid;
    } else {
      var that = this;
      app.CallbackFn = data => {
        console.log('CallbackFn.data-->' + data)
        that.data.openid = data;
        that.onQuery(that);
      }
    }
  },

  onShow: function() {
    console.log("activity->onShow");
    var that = this;
    // 列表本身按页从云端拉取，全量缓存同步只在冷启动做一次，避免每次进首页都全表扫描
    if (this.data.fullSynced) {
      that.onQuery(that);
      return;
    }
    cloudActivities.syncToCache().then(function () {
      that.data.fullSynced = true;
      that.onQuery(that);
    }).catch(function (err) {
      console.warn('sync cloud activities failed:', err);
      that.onQuery(that);
    });
  },

  onPullDownRefresh: function() {
    console.log("activity->onPullDownRefresh");
    var that = this;
    this.setData({ visibleCount: 20 });
    cloudActivities.syncToCache().then(function () {
      that.data.fullSynced = true;
      that.onQuery(that);
      wx.stopPullDownRefresh();
    }).catch(function (err) {
      console.warn('sync cloud activities failed:', err);
      that.onQuery(that);
      wx.stopPullDownRefresh();
    });
  },

  decorateActivities: function (activities) {
    var currentTime = new Date().getTime();
    var weekNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    for (let i = 0; i < activities.length; i++) {
      activities[i].subjectText = util.shortSubject(activities[i].subject, 20);
      var status = util.getActivityStatus(activities[i], currentTime);
      activities[i].expired = status.expired;
      activities[i].inProgress = status.inProgress;
      var showParts = (activities[i].showTime || '').split(' ');
      var dateParts = (showParts[0] || '').split('-');
      activities[i].dateBadge = dateParts.length === 3
        ? parseInt(dateParts[1], 10) + '/' + parseInt(dateParts[2], 10)
        : (showParts[0] || '');
      activities[i].monthText = dateParts.length === 3 ? parseInt(dateParts[1], 10) + '月' : '';
      activities[i].dayText = dateParts.length === 3 ? parseInt(dateParts[2], 10) + '日' : (showParts[0] || '');
      activities[i].shortTime = showParts[1] || '';
      activities[i].venueText = util.venueText(activities[i].location);
      var activityDate = activities[i].time ? new Date(activities[i].time) : null;
      activities[i].weekDay = activityDate ? weekNames[activityDate.getDay()] : '';
      var activityYear = activityDate ? activityDate.getFullYear() : 0;
      activities[i].yearBadge = activityYear && activityYear !== new Date().getFullYear()
        ? String(activityYear) : '';
      activities[i].statusText = status.statusText;
      var expected = activities[i].expectedCount || 0;
      var signed = (activities[i].signUpList || []).length;
      activities[i].progressPercent = expected > 0
        ? Math.min(100, Math.round(signed / expected * 100))
        : 0;
      activities[i].progressColor = util.getProgressColor(activities[i].progressPercent);
      var ownerId = activities[i]._openid;
      var identity = app.globalData.cloudOpenId || app.globalData.openid;
      // 只有明确属于自己发布的活动才可左滑；缺少 _openid 的条目（脱敏视图）一律不给删除/复制入口
      activities[i].canSwipe = !!ownerId && (
        String(ownerId).indexOf('local_') === 0 || ownerId === identity
      );
    }
    return activities;
  },

  onQuery: function(_this) {
    _this.queryAvatarUrl(_this);
    _this.loadActivitiesPage(0, true).then(function () {
      wx.stopPullDownRefresh();
    });
  },

  loadActivitiesPage: function (skip, replace) {
    var that = this;
    // 上拉加载期间忽略新的上拉请求，避免同一批数据被重复追加
    if (!replace && that.data.loading) return Promise.resolve();
    var seq = ++that.data.requestSeq;
    that.data.loading = true;
    return cloudActivities.list({ skip: skip, limit: 20 }).then(function (res) {
      // 已被更新的请求抢占：丢弃本次响应，避免旧页覆盖新页
      if (seq !== that.data.requestSeq) return;
      var items = (res && res.items) || [];
      var merged = replace ? items : (that.data.activities || []).concat(items);
      // 翻页期间排序可能因他人报名而变化，按 _id 去重避免同一活动重复出现
      var seen = {};
      merged = merged.filter(function (a) {
        var id = a && a._id;
        if (!id) return true;
        if (seen[id]) return false;
        seen[id] = true;
        return true;
      });
      var decorated = that.decorateActivities(merged);
      that.data.activities = decorated;
      // skip 用「已从服务端消费掉的条数」，不能用去重后的列表长度
      that.data.loadedCount = replace ? items.length : (that.data.loadedCount + items.length);
      that.setData({
        activities: decorated,
        visibleActivities: decorated,
        hasMoreActivities: !!(res && res.hasMore),
        activeCount: decorated.filter(function (a) { return !a.expired; }).length,
        dataLoaded: true
      });
    }).catch(function (err) {
      if (seq !== that.data.requestSeq) return;
      console.warn('load activities page failed:', err);
      // 上拉失败时保留已加载列表，不整体回退缓存
      if (!replace) {
        that.setData({ hasMoreActivities: false });
        return;
      }
      var cached = that.decorateActivities(localActivities.getLocalActivities());
      var shown = cached.slice(0, 20);
      that.data.activities = shown;
      that.data.loadedCount = shown.length;
      that.setData({
        activities: shown,
        visibleActivities: shown,
        hasMoreActivities: false,
        activeCount: shown.filter(function (a) { return !a.expired; }).length,
        dataLoaded: true
      });
    }).then(function () {
      if (seq === that.data.requestSeq) that.data.loading = false;
    });
  },

  onReachBottom: function () {
    if (!this.data.hasMoreActivities || this.data.loading) return;
    this.loadActivitiesPage(this.data.loadedCount, false);
  },

  onCopyTap: function (e) {
    var item = this.data.activities[parseInt(e.currentTarget.dataset.index, 10)];
    if (!item || !item.canSwipe) return;
    this.data.swipeAction = 'copy';
  },

  onDeleteTap: function (e) {
    var item = this.data.activities[parseInt(e.currentTarget.dataset.index, 10)];
    if (!item || !item.canSwipe) return;
    this.data.swipeAction = 'delete';
  },

  onCellClose(e) {
    var dataIndex = parseInt(e.currentTarget.dataset.index);
    const { position, instance } = e.detail;
    switch (position) {
      case 'left':
      case 'cell':
        this.data.swipeAction = '';
        instance.close();
        break;
      case 'right':
        var action = this.data.swipeAction;
        this.data.swipeAction = '';
        if (action === 'copy') {
          this.copyActivity(dataIndex, instance);
        } else if (action === 'delete') {
          this.deleteActivity(dataIndex, instance);
        } else {
          instance.close();
        }
        break;
    }
  },

  // 左滑复制：带出该活动的主题/时长/人数/场地，进入新建态，时间与名单清空
  copyActivity: function (dataIndex, instance) {
    var activityInfo = this.data.activities[dataIndex];
    if (!activityInfo || !activityInfo.canSwipe) {
      instance.close();
      return;
    }
    var location = activityInfo.location || {};
    var fallback = userLocation.getFallbackCoordinate();
    var draft = {
      subject: activityInfo.subject || '',
      duration: activityInfo.duration || '120',
      expectedCount: Number(activityInfo.expectedCount) || 0,
      location: {
        longitude: Number(location.longitude) || fallback.longitude,
        latitude: Number(location.latitude) || fallback.latitude,
        name: String(location.name || '').trim(),
        court: String(location.court || '').trim().slice(0, 20),
        address: String(location.address || '').trim()
      }
    };
    try {
      wx.setStorageSync('footballer_clone_draft', draft);
    } catch (err) {
      console.warn('save clone draft failed:', err);
    }
    instance.close();
    wx.navigateTo({
      url: '/pages/editActivity/editActivity?clone=1'
    });
  },

  onChooseAvatar: function (e) {
    console.log(e.detail.avatarUrl)
    this.data.avatarUrl = e.detail.avatarUrl;
    this.setData({
      avatarUrl: this.data.avatarUrl
    });
    this.saveAvatarUrl(this)
  },

  queryAvatarUrl: function(_this) {
    if (0 == _this.data.openid.length) return;
    _this.data.avatarUrl = wx.getStorageSync(app.globalData.avatarKey) || app.globalData.avatarUrl;
    app.globalData.avatarUrl = _this.data.avatarUrl;
    _this.data.nameNote = wx.getStorageSync(app.globalData.noteKey) || '';
    _this.setData({
      avatarUrl: _this.data.avatarUrl,
      nameNote: _this.data.nameNote
    });
  },

  saveAvatarUrl: function(_this) {
    wx.setStorageSync(app.globalData.avatarKey, _this.data.avatarUrl);
    app.globalData.avatarUrl = _this.data.avatarUrl;
  },

  deleteActivity: function (dataIndex, instance) {
    var activityInfo = this.data.activities[dataIndex];
    if (!activityInfo || !activityInfo.canSwipe) {
      instance.close();
      return;
    }
    var that = this;
    Dialog.confirm({
      title: '提示',
      message: '确认删除这条活动？删除后无法恢复。',
      zIndex: 999
    }).then(() => {
      wx.showLoading({
        title: '删除中...',
      });
      var task = cloudActivities.isCloudReady()
        ? cloudActivities.remove(activityInfo._id)
        : Promise.resolve(localActivities.deleteLocalActivity(activityInfo._id));
      task.then(function () {
        that.onQuery(that);
        that.notify('success', '删除活动成功');
      }).catch(function (err) {
        that.notify('warning', '删除活动失败：' + (err && err.message ? err.message : '请重试'));
      }).then(function () {
        wx.hideLoading();
        instance.close();
      });
    }).catch(() => {
      // on cancel
      instance.close();
    });
  },

  toEditPage: function(e) {
    var page_url = '/pages/editActivity/editActivity';
    wx.navigateTo({
      url: page_url,
    });
  },

  notify: function (tp, msg) {
    Notify({
      type: tp,
      message: msg,
      duration: 2000
    });
  }
})