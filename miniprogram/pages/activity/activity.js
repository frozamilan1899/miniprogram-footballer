const app = getApp();
const db = app.globalData.db || {};
const _ = db.command || {};
var localActivities = require('../../common-js/localActivities.js');
var cloudActivities = require('../../common-js/cloudActivities.js');
var util = require('../../common-js/util.js');
var activityTypes = require('../../common-js/activityTypes.js');
var userLocation = require('../../common-js/userLocation.js');

import Notify from '../../miniprogram_npm/@vant/weapp/notify/notify';
import Dialog from '../../miniprogram_npm/@vant/weapp/dialog/dialog';

// 筛选视图下一屏至少展示的条数：不足时继续自动拉取下一页补足
var FILTER_FILL_MIN = 6;
// 自动补页上限，避免异常数据导致连续请求停不下来
var FILTER_FILL_MAX_PAGES = 10;
// 云函数 removeBatch 一次最多接收 200 个 id
var REMOVE_BATCH_LIMIT = 200;

Page({

  data: {
    dbName: "activities",
    avatarDbName: "avatars",
    openid: '',
    activities: [],
    visibleActivities: [],
    filter: 'all', // all 全部 | mine 我创建的 | joined 我参与的
    selecting: false,
    selectedCount: 0,
    allOwnSelected: false,
    hasMoreActivities: false,
    dataLoaded: false,
    // 分页并发保护：同一时刻只允许一个请求在途，replace 请求可抢占旧请求
    loading: false,
    requestSeq: 0,
    // 已从服务端消费掉的条数，作为下一页 skip（去重后列表长度可能小于它）
    loadedCount: 0,
    // 冷启动是否已做过一次全量缓存同步
    fullSynced: false,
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
    // 切走再回来时退出多选态，避免已选状态与重新拉取的列表不一致
    if (this.data.selecting) {
      var selectedList = this.data.activities || [];
      for (var i = 0; i < selectedList.length; i++) {
        if (selectedList[i]) selectedList[i].selected = false;
      }
      var backFilter = this._filterBeforeSelect || 'all';
      this._filterBeforeSelect = null;
      this.setData({ selecting: false, filter: backFilter });
      this.refreshVisible();
    }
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
    if (this.data.selecting) {
      wx.stopPullDownRefresh();
      return;
    }
    var that = this;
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
    var identity = app.globalData.cloudOpenId || app.globalData.openid || '';
    for (let i = 0; i < activities.length; i++) {
      activities[i].titleText = util.activityTitle(activities[i]);
      activities[i].typeLabel = activityTypes.labelOf(activities[i].activityType);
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
      // 按活动时长推算结束时间，卡片时间行展示起止区间（如 13:00 - 15:00）
      var durationMin = parseInt(activities[i].duration, 10);
      if (!Number.isFinite(durationMin) || durationMin <= 0) durationMin = 120;
      var startTime = Number(activities[i].time) || 0;
      var endTimeText = '';
      if (startTime) {
        var endDate = new Date(startTime + durationMin * 60 * 1000);
        var padTime = function (n) { return n < 10 ? '0' + n : String(n); };
        endTimeText = padTime(endDate.getHours()) + ':' + padTime(endDate.getMinutes());
      }
      activities[i].endTimeText = endTimeText;
      activities[i].timeRangeText = activities[i].shortTime
        ? (endTimeText ? activities[i].shortTime + ' - ' + endTimeText : activities[i].shortTime)
        : '';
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
      // 只有明确属于自己发布的活动才可左滑；缺少 _openid 的条目（脱敏视图）一律不给删除/复制入口
      activities[i].canSwipe = !!ownerId && (
        String(ownerId).indexOf('local_') === 0 || ownerId === identity
      );
      var signUpList = activities[i].signUpList || [];
      var askForLeaveList = activities[i].askForLeaveList || [];
      activities[i].joined = !!identity && (
        signUpList.some(function (m) { return m && m.openid === identity; }) ||
        askForLeaveList.some(function (m) { return m && m.openid === identity; })
      );
      activities[i].selected = false;
    }
    return activities;
  },

  // 按当前筛选与多选态重算可见列表、已选数量与全选状态
  refreshVisible: function () {
    var filter = this.data.selecting ? 'all' : this.data.filter;
    var list = this.data.activities || [];
    var visible = [];
    var selectedCount = 0;
    var ownCount = 0;
    var ownSelected = 0;
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item) continue;
      if (item.canSwipe) {
        ownCount++;
        if (item.selected) ownSelected++;
      }
      if (item.selected) selectedCount++;
      if (filter === 'mine' && !item.canSwipe) continue;
      if (filter === 'joined' && !item.joined) continue;
      visible.push(Object.assign({}, item));
    }
    this.setData({
      visibleActivities: visible,
      selectedCount: selectedCount,
      allOwnSelected: ownCount > 0 && ownSelected === ownCount
    });
  },

  findActivity: function (id) {
    var list = this.data.activities || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i]._id === id) return list[i];
    }
    return null;
  },

  onQuery: function(_this) {
    _this.loadActivitiesPage(0, true).then(function () {
      wx.stopPullDownRefresh();
    });
  },

  loadActivitiesPage: function (skip, replace) {
    var that = this;
    // 上拉加载期间忽略新的上拉请求，避免同一批数据被重复追加
    if (!replace && that.data.loading) return Promise.resolve();
    if (replace) that._fillPages = 0;
    var seq = ++that.data.requestSeq;
    that.data.loading = true;
    that.setData({ loading: true });
    return cloudActivities.list({ skip: skip, limit: 20 }).then(function (res) {
      // 已被更新的请求抢占：丢弃本次响应，避免旧页覆盖新页
      if (seq !== that.data.requestSeq) return;
      var items = (res && res.items) || [];
      var merged = replace ? items : (that.data.activities || []).concat(items);
      if (replace) {
        // 登录就绪后尚未上云的本地活动（local_act_）在首页继续展示，避免导入完成前/失败时整批消失
        var pendingLocal = localActivities.getLocalActivities().filter(function (a) {
          return a && String(a._id || '').indexOf('local_act_') === 0;
        });
        if (pendingLocal.length) merged = pendingLocal.concat(merged);
      }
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
        hasMoreActivities: !!(res && res.hasMore),
        dataLoaded: true,
        loading: false
      });
      that.refreshVisible();
    }).catch(function (err) {
      if (seq !== that.data.requestSeq) return;
      console.warn('load activities page failed:', err);
      // 上拉失败时保留已加载列表，不整体回退缓存
      if (!replace) {
        that.setData({ hasMoreActivities: false, loading: false });
        return;
      }
      var cached = that.decorateActivities(localActivities.getLocalActivities());
      var shown = cached.slice(0, 20);
      that.data.activities = shown;
      that.data.loadedCount = shown.length;
      that.setData({
        activities: shown,
        hasMoreActivities: false,
        dataLoaded: true,
        loading: false
      });
      that.refreshVisible();
    }).then(function () {
      if (seq === that.data.requestSeq) {
        that.data.loading = false;
        that.maybeFillFiltered();
      }
    });
  },

  // 筛选后可见条目不足一屏且云端还有更多时，继续自动翻页补足
  maybeFillFiltered: function () {
    if (this.data.selecting) return;
    if (this.data.filter === 'all') return;
    if (!this.data.hasMoreActivities || this.data.loading) return;
    if ((this.data.visibleActivities || []).length >= FILTER_FILL_MIN) return;
    if ((this._fillPages || 0) >= FILTER_FILL_MAX_PAGES) return;
    this._fillPages = (this._fillPages || 0) + 1;
    this.loadActivitiesPage(this.data.loadedCount, false);
  },

  onReachBottom: function () {
    if (this.data.selecting) return;
    if (!this.data.hasMoreActivities || this.data.loading) return;
    this.loadActivitiesPage(this.data.loadedCount, false);
  },

  // 筛选下当前已加载 0 条但云端还有更多（例如到自动补页上限）时，手动继续加载下一页
  onContinueLoad: function () {
    if (this.data.selecting || this.data.loading || !this.data.hasMoreActivities) return;
    this._fillPages = 0;
    this.loadActivitiesPage(this.data.loadedCount, false);
  },

  // 丢弃仍在途的列表请求：进入多选、开始批量删除时调用，
  // 避免旧响应回来后清空选中态，或把刚删除的活动重新合并回列表
  discardPendingList: function () {
    this.data.requestSeq = (this.data.requestSeq || 0) + 1;
    if (this.data.loading) {
      this.data.loading = false;
      this.setData({ loading: false });
    }
  },

  onFilterTap: function (e) {
    // 多选态下筛选栏隐藏，避免状态切换造成选中项不可见仍被删除
    if (this.data.selecting) return;
    var next = e.currentTarget.dataset.filter;
    if (!next || next === this.data.filter) return;
    this._fillPages = 0;
    this.setData({ filter: next });
    this.refreshVisible();
    this.maybeFillFiltered();
  },

  enterSelect: function () {
    // 进入多选前丢弃在途请求：旧响应回来执行 decorateActivities 会把刚勾选的 selected 清空
    this.discardPendingList();
    var list = this.data.activities || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i]) list[i].selected = false;
    }
    this._filterBeforeSelect = this.data.filter;
    this._fillPages = 0;
    this.setData({ selecting: true, filter: 'all' });
    this.refreshVisible();
  },

  exitSelect: function () {
    var list = this.data.activities || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i]) list[i].selected = false;
    }
    var backFilter = this._filterBeforeSelect || 'all';
    this._filterBeforeSelect = null;
    this._fillPages = 0;
    this.setData({ selecting: false, filter: backFilter });
    this.refreshVisible();
    this.maybeFillFiltered();
  },

  onCardTap: function (e) {
    var id = e.currentTarget.dataset.id;
    var item = this.findActivity(id);
    if (!item) return;
    if (this.data.selecting) {
      if (!item.canSwipe) {
        this.notify('warning', '只有自己创建的活动可以删除');
        return;
      }
      item.selected = !item.selected;
      this.refreshVisible();
      return;
    }
    wx.navigateTo({
      url: '/pages/editActivity/editActivity?id=' + encodeURIComponent(id)
    });
  },

  toggleSelectAll: function () {
    if (!this.data.selecting) return;
    var list = this.data.activities || [];
    var own = list.filter(function (a) { return a && a.canSwipe; });
    if (!own.length) {
      this.notify('warning', '还没有你创建的活动');
      return;
    }
    var allSelected = own.every(function (a) { return a.selected; });
    own.forEach(function (a) { a.selected = !allSelected; });
    this.refreshVisible();
  },

  onDeleteSelected: function () {
    if (!this.data.selecting || this._deleting || this._confirmingDelete) return;
    var that = this;
    var selected = (this.data.activities || []).filter(function (a) {
      return a && a.selected && a.canSwipe;
    });
    if (!selected.length) return;
    var ids = selected.map(function (a) { return a._id; });
    this._confirmingDelete = true;
    Dialog.confirm({
      title: '删除 ' + ids.length + ' 场活动？',
      message: '删除后无法恢复，活动与名单将一并移除',
      zIndex: 999
    }).then(function () {
      that._confirmingDelete = false;
      if (that._deleting) return;
      that._deleting = true;
      // 删除期间丢弃在途列表请求，避免旧响应把刚删掉的活动重新合并回列表
      that.discardPendingList();
      wx.showLoading({ title: '删除中...' });
      return that.batchRemoveIds(ids).then(function (res) {
        that._deleting = false;
        wx.hideLoading();
        var removed = (res && res.removed) || [];
        var failed = (res && res.failed) || [];
        that.applyBatchRemoved(removed);
        that.finishBatchDelete(removed.length, failed.length);
      }, function (err) {
        that._deleting = false;
        wx.hideLoading();
        console.warn('batch remove failed:', err && err.message);
        that.notify('warning', '删除失败，请重试');
      });
    }).catch(function () {
      // 用户取消，保留多选态
      that._confirmingDelete = false;
    });
  },

  // 批量删除：local_act_ 只删本地；云端活动按 200 个一批调用 removeBatch
  batchRemoveIds: function (ids) {
    var removed = [];
    var failed = [];
    var localIds = [];
    var cloudIds = [];
    ids.forEach(function (id) {
      if (String(id || '').indexOf('local_act_') === 0) localIds.push(id);
      else cloudIds.push(id);
    });
    localIds.forEach(function (id) {
      try {
        localActivities.deleteLocalActivity(id);
        removed.push(id);
      } catch (err) {
        failed.push(id);
      }
    });
    if (!cloudIds.length) return Promise.resolve({ removed: removed, failed: failed });
    if (!cloudActivities.isCloudReady()) {
      return Promise.resolve({ removed: removed, failed: failed.concat(cloudIds) });
    }
    var chunks = [];
    for (var i = 0; i < cloudIds.length; i += REMOVE_BATCH_LIMIT) {
      chunks.push(cloudIds.slice(i, i + REMOVE_BATCH_LIMIT));
    }
    var chain = Promise.resolve();
    chunks.forEach(function (chunk) {
      chain = chain.then(function () {
        return cloudActivities.removeBatch(chunk).then(function (res) {
          (res && res.removed || []).forEach(function (id) { removed.push(id); });
          (res && res.failed || []).forEach(function (id) { failed.push(id); });
        }).catch(function (err) {
          console.warn('removeBatch chunk failed:', err && err.message);
          chunk.forEach(function (id) { failed.push(id); });
        });
      });
    });
    return chain.then(function () {
      return { removed: removed, failed: failed };
    });
  },

  applyBatchRemoved: function (removed) {
    if (!removed || !removed.length) return;
    var removedMap = {};
    var removedCloud = 0;
    removed.forEach(function (id) {
      removedMap[id] = true;
      if (String(id || '').indexOf('local_act_') !== 0) removedCloud++;
    });
    var kept = (this.data.activities || []).filter(function (a) {
      return a && !removedMap[a._id];
    });
    this.data.activities = kept;
    // 服务端已删除的活动同步从分页游标里扣除，避免下一页 skip 跳过被顶上前来的活动
    this.data.loadedCount = Math.max(0, (this.data.loadedCount || 0) - removedCloud);
    this.setData({ activities: kept });
  },

  finishBatchDelete: function (removedCount, failedCount) {
    var backFilter = this._filterBeforeSelect || 'all';
    this._filterBeforeSelect = null;
    var kept = this.data.activities || [];
    for (var i = 0; i < kept.length; i++) {
      if (kept[i]) kept[i].selected = false;
    }
    this._fillPages = 0;
    this.setData({ selecting: false, filter: backFilter });
    this.refreshVisible();
    if (!(this.data.activities || []).length && this.data.hasMoreActivities) {
      // 已加载的活动被全部删光且云端还有更多：重新拉第一页，避免列表空白且无任何加载提示
      this.loadActivitiesPage(0, true);
    } else {
      this.maybeFillFiltered();
    }
    if (failedCount > 0) {
      this.notify('warning', removedCount > 0
        ? '已删除 ' + removedCount + ' 场，' + failedCount + ' 场删除失败，请重试'
        : failedCount + ' 场删除失败，请重试');
    } else if (removedCount > 0) {
      this.notify('success', '已删除 ' + removedCount + ' 场活动');
    }
  },

  onCopyTap: function (e) {
    var item = this.findActivity(e.currentTarget.dataset.id);
    if (!item || !item.canSwipe) return;
    this.data.swipeAction = 'copy';
  },

  onDeleteTap: function (e) {
    var item = this.findActivity(e.currentTarget.dataset.id);
    if (!item || !item.canSwipe) return;
    this.data.swipeAction = 'delete';
  },

  onCellClose(e) {
    var id = e.currentTarget.dataset.id;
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
          this.copyActivity(id, instance);
        } else if (action === 'delete') {
          this.deleteActivity(id, instance);
        } else {
          instance.close();
        }
        break;
    }
  },

  // 左滑复制：带出该活动的类型/时长/人数/场地，进入新建态，时间与名单清空
  copyActivity: function (id, instance) {
    var activityInfo = this.findActivity(id);
    if (!activityInfo || !activityInfo.canSwipe) {
      instance.close();
      return;
    }
    var location = activityInfo.location || {};
    var fallback = userLocation.getFallbackCoordinate();
    var draft = {
      activityType: activityTypes.normalize(activityInfo.activityType) || activityTypes.DEFAULT_TYPE,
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

  deleteActivity: function (id, instance) {
    var activityInfo = this.findActivity(id);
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
      // local_act_ 尚未上云，永远只删本地，不能拿它当云端 ID 调 remove
      var isLocalActivity = String(activityInfo._id || '').indexOf('local_act_') === 0;
      var task = (!isLocalActivity && cloudActivities.isCloudReady())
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
