const app = getApp();
var util = require('../../common-js/util.js');
var localActivities = require('../../common-js/localActivities.js');
var cloudActivities = require('../../common-js/cloudActivities.js');
var localSettings = require('../../common-js/localSettings.js');
var sharePayload = require('../../common-js/sharePayload.js');
var cloudConfig = require('../../common-js/cloudConfig.js');
var navigation = require('../../common-js/navigation.js');
var userLocation = require('../../common-js/userLocation.js');
var activityTypes = require('../../common-js/activityTypes.js');

import Notify from '../../miniprogram_npm/@vant/weapp/notify/notify';
import Dialog from '../../miniprogram_npm/@vant/weapp/dialog/dialog';

Page({
  data: {
    dbName: "activities",
    activityId: "",
    activityInfo: {
      subject: "",
      activityType: activityTypes.DEFAULT_TYPE,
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
        court: '',
        address: ''
      },
      updateTime: 0,
      referredOpenIds: []
    },
    publishNewActivity: true,
    submitButtonText: '创建活动',
    submitting: false,
    activityTypeOptions: activityTypes.options(),
    // 昵称弹层：报名 / 请假 / 修改本人昵称共用（微信官方 input type="nickname"）
    nicknameSheetVisible: false,
    nicknameAction: '',
    nicknameTitle: '',
    nicknameConfirmText: '',
    nicknameValue: '',
    nicknameSubmitting: false,
    pendingLocationFromPicker: false,
    // 用户已明确选定场地（常用位置选点 / 已保存活动）后，异步定位结果不得再覆盖场地坐标
    locationChosen: false,
    publisher: true,
    timeDisabled: false,
    locationDisabled: false,
    expired: false,
    inProgress: false,
    // ------------------------------
    markers: [],
    currentLocation: Object.assign({
      name: '',
      court: '',
      address: ''
    }, userLocation.getFallbackCoordinate()),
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
    showDurationPickerFlag: false,
    durationColumns: ['30', '60', '90', '120', '150', '180'],
    durationDefaultIndex: 3
  },

  onLoad: function(options) {
    console.log(options);
    if ('clone' in options) {
      // 首页左滑「复制」：带出草稿配置进入新建态，时间与名单清空
      var draft = null;
      try {
        draft = wx.getStorageSync('footballer_clone_draft');
        wx.removeStorageSync('footballer_clone_draft');
      } catch (err) {
        console.warn('read clone draft failed:', err);
      }
      if (draft) {
        this.applyCloneConfig(draft);
        this.data.cloneNotice = true;
      } else {
        this.applyPreferences();
      }
    } else if ('venue' in options) {
      // 找球场「在这里创建活动」：带入选定球场进入新建态（场地来自地图选点，零手输）
      this.data.publishNewActivity = true;
      this.applyPreferences();
      var pick = null;
      try {
        pick = wx.getStorageSync('footballer_venue_pick');
        wx.removeStorageSync('footballer_venue_pick');
      } catch (err) {
        console.warn('read venue pick failed:', err);
      }
      if (pick && pick.location && pick.location.name) {
        var venueLocation = {
          longitude: Number(pick.location.longitude) || 0,
          latitude: Number(pick.location.latitude) || 0,
          name: String(pick.location.name || '').trim().slice(0, 40),
          court: '',
          address: String(pick.location.address || '').trim().slice(0, 80)
        };
        // 已明确选定球场：迟到的定位结果不得覆盖场地坐标
        this.data.locationChosen = true;
        this.data.activityInfo.location = venueLocation;
        this.data.currentLocation = Object.assign({}, venueLocation);
        this.data.markers = this.createMarkers(venueLocation);
        this.setData({
          'activityInfo.location': venueLocation,
          currentLocation: this.data.currentLocation,
          markers: this.data.markers
        });
      }
    } else if ('id' in options) {
      // 打开已有数据的活动，因为有id
      this.data.publishNewActivity = false;
      this.data.activityId = options.id;
      if (String(options.id || '').indexOf('local_act_') === 0) {
        // 尚未上云的本地活动：只读本地，不能把 local_act_ 当云端 ID 请求
        if (!this.queryDataFromCache(true)) {
          this.notify('warning', '活动不存在或已被创建人删除');
        }
      } else {
        // 始终优先读云端权威数据：创建人走 manage（含名单身份与版本号），其他人走脱敏 get；
        // 本地缓存只在云端不可用时做只读兜底
        this.queryDataFromCloud();
      }
    } else {
      this.data.publishNewActivity = true;
      this.applyPreferences();
    }

    // 设置按钮文案与转发活动按钮是否可以操作
    this.setData({
      publishNewActivity: this.data.publishNewActivity,
      submitButtonText: this.data.publishNewActivity ? '创建活动' : '保存修改'
    });

    // 这是胶囊按键里的“转发”按钮是否可以显示
    if (this.data.publishNewActivity) {
      wx.hideShareMenu({});
    } else {
      wx.showShareMenu({});
    }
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
    this.data.maskedView = false;
    this.data.expired = false;
    this.data.showTimePickerFlag = false;
    this.data.showDurationPickerFlag = false;
    this.data.pendingLocationFromPicker = false;
    this.data.locationChosen = false;
  },

  // 新建活动：应用发布偏好（默认时长、默认参与人数）并获取当前位置
  applyPreferences: function () {
    this.data.publishNewActivity = true;
    this.data.locationChosen = false;
    var prefs = localSettings.getPreferences();
    var defaultDuration = prefs.defaultDuration || '120';
    var defaultExpectedCount = Number(prefs.defaultExpectedCount) || 0;
    var durationIndex = this.data.durationColumns.indexOf(defaultDuration);
    if (durationIndex < 0) durationIndex = 3;
    this.data.activityInfo.duration = defaultDuration;
    this.data.activityInfo.expectedCount = defaultExpectedCount;
    this.data.activityInfo.activityType = activityTypes.DEFAULT_TYPE;
    this.setData({
      'activityInfo.duration': defaultDuration,
      'activityInfo.expectedCount': defaultExpectedCount,
      'activityInfo.activityType': activityTypes.DEFAULT_TYPE,
      expectedCountInput: defaultExpectedCount > 0 ? String(defaultExpectedCount) : '',
      durationDefaultIndex: durationIndex
    });
    this.getCurrentLocation();
  },

  // 从首页左滑复制的草稿进入新建态：保留类型/时长/人数/场地，清空时间与名单
  applyCloneConfig: function (config) {
    var expected = Number(config.expectedCount) || 0;
    var location = Object.assign({
      name: '',
      court: '',
      address: ''
    }, userLocation.getFallbackCoordinate(), config.location || {});
    location.court = String(location.court || '').trim().slice(0, 20);
    var activityInfo = {
      subject: '',
      activityType: activityTypes.normalize(config.activityType) || activityTypes.DEFAULT_TYPE,
      time: '',
      showTime: '',
      duration: config.duration || '120',
      expectedCount: expected,
      expectedCountInput: expected > 0 ? String(expected) : '',
      signUpList: [],
      askForLeaveList: [],
      location: location,
      updateTime: 0,
      referredOpenIds: []
    };
    this.data.activityInfo = activityInfo;
    this.data.activityId = '';
    this.data.currentLocation = Object.assign({}, location);
    this.data.publishNewActivity = true;
    this.data.publisher = true;
    this.data.maskedView = false;
    this.data.expired = false;
    this.data.inProgress = false;
    this._memberSnapshot = null;
    this.data.timeDisabled = false;
    this.data.locationDisabled = false;
    this.data.pendingLocationFromPicker = false;
    // 复制草稿自带场地：视为用户已选定场地，异步定位不得覆盖
    this.data.locationChosen = !!location.name;
    var markers = this.createMarkers(location);
    this.data.markers = markers;
    var durationIndex = this.data.durationColumns.indexOf(activityInfo.duration);
    if (durationIndex < 0) durationIndex = 3;
    wx.hideShareMenu({});
    this.setData({
      activityInfo: activityInfo,
      activityId: '',
      expectedCountInput: activityInfo.expectedCountInput,
      durationDefaultIndex: durationIndex,
      currentLocation: this.data.currentLocation,
      markers: markers,
      publishNewActivity: true,
      submitButtonText: '创建活动',
      publisher: true,
      expired: false,
      inProgress: false,
      timeDisabled: false,
      locationDisabled: false
    });
  },

  onReady: function () {
    if (this.data.cloneNotice) {
      this.data.cloneNotice = false;
      this.notify('primary', '已复制活动配置，请重新选择日期时间');
    }
  },

  onSubscribeNotice: function () {
    var that = this;
    if (!this.data.activityId || this.data.publishNewActivity || this.data.expired) return;
    if (this.isLocalActivityId(this.data.activityId)) {
      this.notify('warning', '活动同步到云端后才能订阅通知');
      return;
    }
    var progressId = cloudConfig.subscribeTemplates.progress;
    var cancelId = cloudConfig.subscribeTemplates.cancel;
    wx.requestSubscribeMessage({
      tmplIds: [progressId, cancelId],
      success: function (res) {
        var progress = !!(res && res[progressId] === 'accept');
        var cancel = !!(res && res[cancelId] === 'accept');
        if (!progress && !cancel) {
          that.notify('warning', '未授权订阅，将收不到活动通知');
          return;
        }
        cloudActivities.subscribe(that.data.activityId, {
          progress: progress,
          cancel: cancel
        }).then(function () {
          that.notify('success', '已订阅活动通知');
        }).catch(function (err) {
          that.notify('warning', (err && err.message) || '订阅失败');
        });
      },
      fail: function () {
        that.notify('warning', '订阅消息请求失败');
      }
    });
  },

  onShareAppMessage: function(option) {
    var activity = this.data.activityInfo;
    if (!activity || !activity._id || this.isLocalActivityId(activity._id)) {
      return { title: '咱们球场见', imageUrl: '/images/playground.jpg', path: '/pages/activity/activity' };
    }
    var query = sharePayload.buildShareQuery(activity);
    return {
      title: sharePayload.buildShareTitle(activity),
      imageUrl: '/images/playground.jpg',
      path: '/pages/invite/invite?' + query
    };
  },

  queryDataFromCloud: function() {
    // 创建人走管理视图（含名单 openid 与 version），其他人回退脱敏只读视图
    var that = this;
    wx.showLoading({ title: '加载中' });
    cloudActivities.manage(that.data.activityId).then(function (activity) {
      that.data.publisher = true;
      that.data.maskedView = false;
      that.applyLoadedActivity(activity);
    }).catch(function () {
      // 脱敏的只读视图不含 referredOpenIds，补空数组避免创建人保存时报错
      return cloudActivities.get(that.data.activityId).then(function (activity) {
        that.data.publisher = !!activity.isPublisher;
        // 脱敏视图没有名单身份：创建人在此视图下不能移除他人成员
        that.data.maskedView = true;
        if (!Array.isArray(activity.referredOpenIds)) activity.referredOpenIds = [];
        that.applyLoadedActivity(activity);
      }).catch(function (err) {
        // 云端明确「活动不存在」时不回退缓存，避免展示已删除活动的旧数据；其余情况回退缓存做只读展示
        var notFound = !!err && err.message === '活动不存在';
        if (notFound || !that.queryDataFromCache()) {
          that.notify('warning', '活动不存在或已被创建人删除');
        }
      });
    }).then(function () {
      wx.hideLoading();
    });
  },

  // 统一应用已加载的活动：记录名单快照、判定三态、按权限渲染
  applyLoadedActivity: function (activity) {
    this.data.activityInfo = activity;
    this.initMemberSnapshot(activity);
    this.checkActivityExpired(this);
    this.adjustUIItems(this);
    if (!this.data.publisher) this.renderPage(this, true);
    this.queryAndSetLoacation(this);
  },

  // 记录打开活动时的名单快照，保存时据此生成增量操作，避免整份覆盖
  initMemberSnapshot: function (activity) {
    if (!activity) {
      this._memberSnapshot = null;
      return;
    }
    this._memberSnapshot = {
      signUpList: (activity.signUpList || []).map(function (m) {
        return { openid: (m && m.openid) || '', content: (m && m.content) || '' };
      }),
      askForLeaveList: (activity.askForLeaveList || []).map(function (m) {
        return { openid: (m && m.openid) || '', content: (m && m.content) || '' };
      })
    };
  },

  // 计算每条名单的「是否本人」与「是否可删」：创建人可删任意成员，参与者只能删自己
  // 取消代填后不存在借用身份的条目，历史无 openid 条目仅创建人可删
  // 脱敏只读视图（manage 失败回退）没有他人身份，创建人在此视图下不能移除他人成员
  decorateMembers: function (activity) {
    if (!activity) return activity;
    var identity = this.getCurrentIdentity(activity._openid);
    var isPublisher = !!this.data.publisher;
    var masked = !!this.data.maskedView;
    ['signUpList', 'askForLeaveList'].forEach(function (key) {
      var list = activity[key];
      if (!Array.isArray(list)) return;
      list.forEach(function (m) {
        if (!m) return;
        var mine = (typeof m.mine === 'boolean')
          ? m.mine
          : (!!identity && !!m.openid && m.openid === identity);
        m.mine = mine;
        m.canDelete = mine || (isPublisher && !masked);
      });
    });
    return activity;
  },

  // 对比当前名单与快照，产出 add / remove / change 增量操作
  // 取消代填后只允许操作本人条目：他人条目一律不产出 ops，避免保存被云端拒绝
  buildMemberOps: function (activity) {
    var snapshot = this._memberSnapshot;
    if (!snapshot || !activity) return [];
    var identity = this.getCurrentIdentity(activity._openid);
    var ops = [];
    function keyOf(m) {
      return (m && m.openid) ? ('id:' + m.openid) : ('name:' + ((m && m.content) || ''));
    }
    function isSelf(m) {
      return !!(m && m.openid && identity && m.openid === identity);
    }
    function collect(listKey) {
      var base = snapshot[listKey] || [];
      var current = activity[listKey] || [];
      var baseMap = {};
      var currentMap = {};
      base.forEach(function (m) { baseMap[keyOf(m)] = m; });
      current.forEach(function (m) { currentMap[keyOf(m)] = m; });
      base.forEach(function (m) {
        if (!currentMap[keyOf(m)] && isSelf(m)) {
          ops.push({ list: listKey, op: 'remove', openid: m.openid || '', content: m.content || '' });
        }
      });
      current.forEach(function (m) {
        if (!isSelf(m)) return;
        var old = baseMap[keyOf(m)];
        if (!old) {
          ops.push({ list: listKey, op: 'add', openid: m.openid || '', content: m.content || '' });
        } else if (old.content !== m.content) {
          ops.push({
            list: listKey,
            op: 'change',
            openid: m.openid || '',
            content: old.content || '',
            newContent: m.content || ''
          });
        }
      });
    }
    collect('signUpList');
    collect('askForLeaveList');
    return ops;
  },

  // 云端不可用或本地未上云活动时的兜底：从本地缓存取活动，返回是否命中
  // silent 为 true 表示本地活动本来就走本地，不提示「无法连接云端」
  queryDataFromCache: function(silent) {
    var cachedActivities = localActivities.getLocalActivities();
    for (let i = 0; i < cachedActivities.length; i++) {
      let cachedActivity = cachedActivities[i];
      if (this.data.activityId == cachedActivity._id) {
        this.data.activityInfo = cachedActivity;
        var ownerId = cachedActivity._openid;
        // 缓存缺少 _openid 时无法确认归属：按只读处理，不给创建人权限
        this.data.publisher = !!ownerId && ownerId === this.getCurrentIdentity(ownerId);
        this.data.maskedView = false;
        this.initMemberSnapshot(cachedActivity);
        this.checkActivityExpired(this);
        this.adjustUIItems(this);
        if (!this.data.publisher) this.renderPage(this, true);
        this.queryAndSetLoacation(this);
        if (!silent) this.notify('warning', '当前无法连接云端，展示的是本地缓存');
        return true;
      }
    }
    return false;
  },

  // 写操作返回完整名单（含 _openid 或 version）时说明已拿到管理视图，解除脱敏只读态，
  // 否则从 manage 回退 get 后即使保存成功也无法继续管理其他成员
  clearMaskedIfFull: function (saved) {
    if (saved && (saved._openid || saved.version !== undefined)) {
      this.data.maskedView = false;
    }
  },

  isLocalActivityId: function (id) {
    return String(id || '').indexOf('local_act_') === 0;
  },

  checkActivityExpired: function(_this) {
    // 三态：报名中 / 进行中 / 已结束；开球后即不可编辑
    var status = util.getActivityStatus(_this.data.activityInfo, Date.now());
    _this.data.expired = status.expired;
    _this.data.inProgress = status.inProgress;
    _this.setData({
      expired: status.expired,
      inProgress: status.inProgress
    });
  },

  guardEditable: function() {
    if (this.data.expired) {
      this.notify('warning', this.data.inProgress ? '活动进行中，不能修改' : '活动已结束，不能修改');
      return false;
    }
    return true;
  },

  getCurrentIdentity: function(ownerId) {
    if (ownerId && String(ownerId).indexOf('local_') === 0) {
      return app.globalData.openid;
    }
    return app.globalData.cloudOpenId || app.globalData.openid;
  },

  refreshPublisher: function () {
    var ownerId = this.data.activityInfo && this.data.activityInfo._openid;
    if (!ownerId) return;
    var isPublisher = ownerId === this.getCurrentIdentity(ownerId);
    if (isPublisher !== this.data.publisher) {
      this.data.publisher = isPublisher;
      this.setData({
        publisher: isPublisher,
        timeDisabled: !isPublisher || this.data.expired,
        locationDisabled: !isPublisher || this.data.expired
      });
    }
    // 登录就绪后若确认是创建人且旧活动没有类型：补默认「约球」，避免保存时才提示选类型
    if (isPublisher && !this.data.expired) {
      var type = activityTypes.normalize(this.data.activityInfo.activityType);
      if (!type) {
        this.data.activityInfo.activityType = activityTypes.DEFAULT_TYPE;
      }
    }
    // 身份就绪后重算名单权限：创建人可删任意成员，参与者只能删自己
    this.decorateMembers(this.data.activityInfo);
    this.setData({ activityInfo: this.data.activityInfo });
  },

  adjustUIItems: function(_this) {
    // 检查本场活动是否为自己发布的活动（云端真实 openid 优先）
    var ownerId = _this.data.activityInfo && _this.data.activityInfo._openid;
    if (ownerId && ownerId !== _this.getCurrentIdentity(ownerId)) {
      _this.data.publisher = false;
      _this.renderPage(_this, true);
    }
    // 开球后（进行中 / 已结束）控件均置为不可用；只有已结束才提示过期，进行中不提示
    if (_this.data.expired) {
      _this.renderPage(_this, true);
      if (!_this.data.inProgress) {
        _this.notify('warning', '活动已过期');
      }
    }
    _this.decorateMembers(_this.data.activityInfo);
  },

  queryAndSetLoacation: function(_this) {
    // 获取并设置活动位置信息
    // 已保存活动自带权威场地：标记为「用户已选定」，并与 currentLocation 断开引用，避免互相污染
    _this.data.currentLocation = Object.assign({}, _this.data.activityInfo.location);
    _this.data.locationChosen = true;
    var markers = _this.createMarkers(_this.data.activityInfo.location);
    _this.data.markers = markers;
    console.log(_this.data.activityInfo);
    _this.deleteNoneElementsInArray(_this);
    var expected = _this.data.activityInfo.expectedCount;
    // 旧活动没有类型：创建人可编辑时默认选中「约球」，只读查看则不预选
    var type = activityTypes.normalize(_this.data.activityInfo.activityType);
    if (!type && _this.data.publisher && !_this.data.expired) type = activityTypes.DEFAULT_TYPE;
    _this.data.activityInfo.activityType = type;
    _this.setData({
      activityInfo: _this.data.activityInfo,
      currentLocation: _this.data.currentLocation,
      markers: _this.data.markers,
      expectedCountInput: (expected > 0) ? String(expected) : ''
    });
  },

  renderPage: function(_this, disabled) {
    // 渲染页面
    if (!_this.data.publisher || _this.data.expired) {
      _this.data.timeDisabled = disabled;
      _this.data.locationDisabled = disabled;
      _this.setData({
        publisher: _this.data.publisher,
        timeDisabled: _this.data.timeDisabled,
        locationDisabled: _this.data.locationDisabled,
        expired: _this.data.expired
      });
    }
  },

  // 活动类型单选：创建人且未过开球时间才可切换
  onSelectType: function (e) {
    if (!this.guardEditable()) return;
    if (!this.data.publisher) return;
    var value = activityTypes.normalize(e && e.currentTarget ? e.currentTarget.dataset.value : '');
    if (!value) return;
    if (this.data.activityInfo.activityType === value) return;
    this.data.activityInfo.activityType = value;
    this.setData({ 'activityInfo.activityType': value });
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
    var type = activityTypes.normalize(this.data.activityInfo.activityType);
    if ('' === type) {
      this.notify('danger', '请选择活动类型');
      return true;
    }
    this.data.activityInfo.activityType = type;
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
    if (this.data.submitting) return;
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
    if (!Array.isArray(this.data.activityInfo.referredOpenIds)) this.data.activityInfo.referredOpenIds = [];
    if (-1 == this.data.activityInfo.referredOpenIds.indexOf(app.globalData.openid)) {
      this.data.activityInfo.referredOpenIds.push(app.globalData.openid);
    }
    this.data.activityInfo.updateTime = new Date().getTime();
    // subject 为服务端必填旧字段：lite 统一由场地名派生（兼容旧版与云端校验）
    this.data.activityInfo.subject = util.activityTitle(this.data.activityInfo);
    var that = this;
    this.setData({ submitting: true, submitButtonText: '创建中...' });
    var task = cloudActivities.isCloudReady()
      ? cloudActivities.create(this.data.activityInfo)
      : Promise.resolve(localActivities.saveLocalActivity(this.data.activityInfo));
    task.then(function (saved) {
      that.data.activityInfo = saved;
      that.data.activityId = saved._id;
      that.deleteNoneElementsInArray(that);
      that.decorateMembers(that.data.activityInfo);
      that.setData({
        activityInfo: that.data.activityInfo,
        activityId: that.data.activityId
      });
      that.notify('success', '活动已创建');
      that.refreshListPage();
      that.delayToHomePage(that);
    }).catch(function (err) {
      that.setData({ submitting: false, submitButtonText: '创建活动' });
      that.notify('warning', '创建失败：' + (err && err.message ? err.message : '请重试'));
    });
  },

  delayToHomePage: function(_this) {
    // 本地保存即时完成，直接返回活动页
    _this.toListPage();
  },

  updateActivityInfo: function() {
    if (!this.guardEditable()) return;
    if (this.data.publishNewActivity) {
      console.log('update skipped: publishing new activity');
      return;
    }
    if (!this.data.publisher) {
      this.notify('warning', '仅可编辑自己创建的活动');
      return;
    }
    // 更新活动基本信息并保存到本地
    if (!this.commitExpectedCount()) {
      return;
    }
    if (!Array.isArray(this.data.activityInfo.referredOpenIds)) this.data.activityInfo.referredOpenIds = [];
    if (-1 == this.data.activityInfo.referredOpenIds.indexOf(app.globalData.openid)) {
      this.data.activityInfo.referredOpenIds.push(app.globalData.openid);
    }
    var _this = this;
    this.data.activityInfo.updateTime = new Date().getTime();
    this.data.activityInfo.subject = util.activityTitle(this.data.activityInfo);
    this.data.activityInfo.activityType = activityTypes.normalize(this.data.activityInfo.activityType) || activityTypes.DEFAULT_TYPE;
    var memberOps = this.buildMemberOps(this.data.activityInfo);
    this.setData({ submitting: true, submitButtonText: '保存中...' });
    var canUseCloud = cloudActivities.isCloudReady() && !this.isLocalActivityId(this.data.activityId);
    var task = canUseCloud
      ? cloudActivities.update(this.data.activityInfo, { memberOps: memberOps })
      : Promise.resolve(localActivities.saveLocalActivity(this.data.activityInfo));
    task.then(function (saved) {
      _this.data.activityInfo = saved;
      _this.data.activityId = saved._id;
      _this.clearMaskedIfFull(saved);
      _this.initMemberSnapshot(saved);
      _this.deleteNoneElementsInArray(_this);
      _this.decorateMembers(_this.data.activityInfo);
      _this.setData({
        activityInfo: _this.data.activityInfo,
        activityId: _this.data.activityId
      });
      _this.notify('success', '活动已保存');
      _this.refreshListPage();
      _this.delayToHomePage(_this);
    }).catch(function (err) {
      _this.setData({ submitting: false, submitButtonText: '保存修改' });
      _this.notify('warning', '保存失败：' + (err && err.message ? err.message : '请重试'));
    });
  },

  // 打开昵称弹层前检查是否已在对应名单中
  openNicknameSheet: function (e) {
    if (!this.guardEditable()) return;
    var tagId = (e && e.currentTarget && e.currentTarget.id) || '';
    if ('signUp' !== tagId && 'askForLeave' !== tagId) return;
    var isSignUp = tagId === 'signUp';
    var listKey = isSignUp ? 'signUpList' : 'askForLeaveList';
    var identity = this.getCurrentIdentity(this.data.activityInfo._openid);
    var list = this.data.activityInfo[listKey] || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && (list[i].mine || (identity && list[i].openid === identity))) {
        this.notify('warning', '你已在' + (isSignUp ? '报名' : '请假') + '名单中');
        return;
      }
    }
    this._renameTarget = null;
    this.setData({
      nicknameSheetVisible: true,
      nicknameAction: tagId,
      nicknameTitle: isSignUp ? '报名' : '请假',
      nicknameConfirmText: isSignUp ? '确认报名' : '确认请假',
      nicknameValue: '',
      nicknameSubmitting: false
    });
  },

  closeNicknameSheet: function () {
    if (this.data.nicknameSubmitting) return;
    this._renameTarget = null;
    this.setData({
      nicknameSheetVisible: false,
      nicknameAction: '',
      nicknameValue: '',
      nicknameSubmitting: false
    });
  },

  onNicknameInput: function (e) {
    var value = (e && e.detail && e.detail.value !== undefined) ? e.detail.value : '';
    this.setData({ nicknameValue: value });
  },

  submitNicknameSheet: function () {
    if (this.data.nicknameSubmitting) return;
    var name = String(this.data.nicknameValue || '').trim();
    var chars = Array.from(name);
    if (!chars.length) {
      this.notify('warning', '请填写昵称');
      return;
    }
    if (chars.length > 20) {
      name = chars.slice(0, 20).join('');
      this.setData({ nicknameValue: name });
    }
    var action = this.data.nicknameAction;
    if (action === 'rename') {
      this.doRenameSelf(name);
    } else if (action === 'signUp' || action === 'askForLeave') {
      this.addLocalName(action, name);
    }
  },

  // 本人报名 / 请假：名单条目只能代表本人，展示名取微信昵称
  addLocalName: function(tagId, name) {
    if (!this.guardEditable()) return;
    var isSignUp = ('signUp' === tagId);
    var displayName = String(name || '').trim();
    if (!displayName) {
      this.notify('warning', '请填写昵称');
      return;
    }
    var listKey = isSignUp ? 'signUpList' : 'askForLeaveList';
    var otherKey = isSignUp ? 'askForLeaveList' : 'signUpList';
    var identity = this.getCurrentIdentity(this.data.activityInfo._openid);
    var list = this.data.activityInfo[listKey] || [];
    for (let i = 0; i < list.length; i++) {
      if (list[i] && (list[i].mine || (identity && list[i].openid === identity))) {
        this.notify('warning', '你已在' + (isSignUp ? '报名' : '请假') + '名单中');
        return;
      }
    }
    var that = this;
    var task;
    var canUseCloud = cloudActivities.isCloudReady() && !this.data.publishNewActivity && !!this.data.activityId
      && !this.isLocalActivityId(this.data.activityId);
    this.setData({ nicknameSubmitting: true });
    if (canUseCloud) {
      task = isSignUp
        ? cloudActivities.signUp(this.data.activityId, displayName)
        : cloudActivities.askForLeave(this.data.activityId, displayName);
    } else {
      // 新建活动尚未有 ID：先暂存内存名单，创建时随 create 一并上云
      list.push({ content: displayName, close: true, openid: identity || '' });
      this.data.activityInfo[listKey] = list;
      this.data.activityInfo[otherKey] = (this.data.activityInfo[otherKey] || []).filter(function (item) {
        return !item || !identity || item.openid !== identity;
      });
      if (!Array.isArray(this.data.activityInfo.referredOpenIds)) this.data.activityInfo.referredOpenIds = [];
      if (-1 == this.data.activityInfo.referredOpenIds.indexOf(app.globalData.openid)) {
        this.data.activityInfo.referredOpenIds.push(app.globalData.openid);
      }
      this.data.activityInfo.updateTime = new Date().getTime();
      task = (!this.data.publishNewActivity && this.data.activityId)
        ? Promise.resolve(localActivities.saveLocalActivity(this.data.activityInfo))
        : Promise.resolve(this.data.activityInfo);
    }
    task.then(function (saved) {
      that.data.activityInfo = saved;
      that.clearMaskedIfFull(saved);
      if (canUseCloud) that.initMemberSnapshot(saved);
      if (saved && saved._id) that.data.activityId = saved._id;
      that.deleteNoneElementsInArray(that);
      that.decorateMembers(that.data.activityInfo);
      that.setData({
        activityInfo: that.data.activityInfo,
        activityId: that.data.activityId,
        nicknameSheetVisible: false,
        nicknameAction: '',
        nicknameValue: '',
        nicknameSubmitting: false
      });
      that.notify('success', displayName + (isSignUp ? '已加入报名名单' : '已加入请假名单'));
      that.refreshListPage();
    }).catch(function (err) {
      that.setData({ nicknameSubmitting: false });
      that.notify('warning', '操作失败：' + (err && err.message ? err.message : '请重试'));
    });
  },

  // 点击自己昵称：打开同一弹层修改本人展示名
  onTagTap: function (e) {
    if (!this.guardEditable()) return;
    var listKey = e.currentTarget.dataset.list;
    var dataIndex = parseInt(e.currentTarget.dataset.index, 10);
    var list = this.data.activityInfo[listKey] || [];
    var member = list[dataIndex];
    if (!member || !member.mine) return;
    this._renameTarget = { listKey: listKey, index: dataIndex };
    this.setData({
      nicknameSheetVisible: true,
      nicknameAction: 'rename',
      nicknameTitle: '修改我的昵称',
      nicknameConfirmText: '保存',
      nicknameValue: member.content || '',
      nicknameSubmitting: false
    });
  },

  doRenameSelf: function(name) {
    var target = this._renameTarget;
    var listKey = target ? target.listKey : '';
    var dataIndex = target ? target.index : -1;
    var list = this.data.activityInfo[listKey] || [];
    var member = list[dataIndex];
    if (!member) return;
    if (name === member.content) {
      this.closeNicknameSheet();
      return;
    }
    var that = this;
    var canUseCloud = cloudActivities.isCloudReady() && !this.data.publishNewActivity && !!this.data.activityId
      && !this.isLocalActivityId(this.data.activityId);
    this.setData({ nicknameSubmitting: true });
    var task = canUseCloud
      ? cloudActivities.rename(this.data.activityId, name)
      : Promise.resolve(that.renameLocalMember(listKey, dataIndex, name));
    task.then(function (saved) {
      that.data.activityInfo = saved || that.data.activityInfo;
      that.clearMaskedIfFull(saved);
      if (canUseCloud) that.initMemberSnapshot(saved);
      that.deleteNoneElementsInArray(that);
      that.decorateMembers(that.data.activityInfo);
      that._renameTarget = null;
      that.setData({
        activityInfo: that.data.activityInfo,
        nicknameSheetVisible: false,
        nicknameAction: '',
        nicknameValue: '',
        nicknameSubmitting: false
      });
      that.notify('success', '已改名为' + name);
      that.refreshListPage();
    }).catch(function (err) {
      that.setData({ nicknameSubmitting: false });
      that.notify('warning', '改名失败：' + (err && err.message ? err.message : '请重试'));
    });
  },

  // 未上云（新建活动）时在内存名单里改自己的名字
  renameLocalMember: function (listKey, dataIndex, name) {
    var list = this.data.activityInfo[listKey] || [];
    if (list[dataIndex]) list[dataIndex].content = name;
    this.data.activityInfo.updateTime = new Date().getTime();
    if (!this.data.publishNewActivity && this.data.activityId) {
      return localActivities.saveLocalActivity(this.data.activityInfo);
    }
    return this.data.activityInfo;
  },

  // 点击报名或者请假标签的删除按钮后触发
  onTagClose: function (e) {
    if (!this.guardEditable()) return;
    var that = this;
    var dataIndex = parseInt(e.currentTarget.dataset.index, 10);
    var tagId = e.currentTarget.id;
    var listKey = ('signUp-tag' === tagId) ? 'signUpList' : 'askForLeaveList';
    var tagDeleteTip = ('signUp-tag' === tagId) ? '取消报名' : '取消请假';
    var list = that.data.activityInfo[listKey] || [];
    var member = (dataIndex >= 0 && dataIndex < list.length) ? list[dataIndex] : null;
    if (!member) return;
    // 前端先按权限拦截：创建人可删任意成员，参与者只能删自己
    if (!member.canDelete) {
      if (that.data.publisher && that.data.maskedView && !member.mine) {
        that.notify('warning', '当前为只读视图，请联网后重新进入活动再管理成员');
      } else {
        that.notify('warning', '只有创建人或本人可以移除该成员');
      }
      return;
    }
    Dialog.confirm({
      title: '提示',
      message: member.mine ? '确认取消？' : '确认移除「' + member.content + '」？',
      zIndex: 999
    }).then(() => {
      var task;
      var canUseCloud = cloudActivities.isCloudReady() && !that.data.publishNewActivity && !!that.data.activityId
        && !that.isLocalActivityId(that.data.activityId);
      if (canUseCloud) {
        // 云端精确删一条：有 openid 按身份+姓名删，历史导入记录按姓名删（仅创建人）
        // 脱敏只读视图不带 openid，本人条目用当前身份补齐，避免被当成历史记录
        var targetOpenId = (member && member.openid) || '';
        if (!targetOpenId && member.mine) {
          targetOpenId = that.getCurrentIdentity(that.data.activityInfo._openid) || '';
        }
        task = cloudActivities.removeMember(
          that.data.activityId,
          targetOpenId,
          (member && member.content) || ''
        );
      } else {
        // 新建活动尚未有 ID：仅从内存名单移除
        list.splice(dataIndex, 1);
        that.data.activityInfo[listKey] = list;
        that.data.activityInfo.updateTime = new Date().getTime();
        task = (!that.data.publishNewActivity && that.data.activityId)
          ? Promise.resolve(localActivities.saveLocalActivity(that.data.activityInfo))
          : Promise.resolve(that.data.activityInfo);
      }
      task.then(function (saved) {
        that.data.activityInfo = saved;
        that.clearMaskedIfFull(saved);
        if (canUseCloud) that.initMemberSnapshot(saved);
        if (saved && saved._id) that.data.activityId = saved._id;
        that.deleteNoneElementsInArray(that);
        that.decorateMembers(that.data.activityInfo);
        that.setData({
          activityInfo: that.data.activityInfo,
          activityId: that.data.activityId
        });
        that.notify('success', tagDeleteTip + '成功');
        that.refreshListPage();
      }).catch(function (err) {
        that.notify('warning', tagDeleteTip + '失败：' + (err && err.message ? err.message : '请重试'));
      });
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
    if (!Array.isArray(array)) return;
    // 原位过滤：forEach 中 splice 会跳过后一个相邻的 null
    var kept = array.filter(function (item) { return item != null; });
    array.length = 0;
    Array.prototype.push.apply(array, kept);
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
    userLocation.resolveCurrentCoordinate().then(function (result) {
      // 用户已明确选定场地后，迟到的定位结果不能再覆盖场地坐标（否则场地名对、坐标变成用户脚下）
      if (that.data.locationChosen) return;
      var preferredLocation = that.data.publishNewActivity
        ? localSettings.getDefaultVenueLocation() : null;
      var nextLocation = preferredLocation
        ? Object.assign({}, preferredLocation, {
          court: String(preferredLocation.court || '').trim().slice(0, 20)
        })
        : {
          longitude: result.coordinate.longitude,
          latitude: result.coordinate.latitude,
          name: '',
          court: '',
          address: ''
        };
      if (preferredLocation) that.data.locationChosen = true;
      // 不与 currentLocation 共用同一对象引用，避免后续任一方修改互相污染
      that.data.currentLocation = Object.assign({}, nextLocation);
      var activityInfo = that.data.activityInfo;
      activityInfo.location = Object.assign({}, nextLocation);
      that.data.activityInfo = activityInfo;
      var markers = that.createMarkers(activityInfo.location);
      that.data.markers = markers;
      that.deleteNoneElementsInArray(that);
      that.setData({
        activityInfo: activityInfo,
        currentLocation: that.data.currentLocation,
        markers: that.data.markers
      });
    });
  },

  openLocation: function(e) {
    if (this.data.expired) return;
    navigation.openNavigation(this.data.activityInfo.location || this.data.currentLocation);
  },

  setLocation: function(_this, location) {
    console.log(location);
    // 用户明确选定了场地：此后不再接受异步定位结果覆盖
    _this.data.locationChosen = true;
    var nextLocation = {
      longitude: location.longitude,
      latitude: location.latitude,
      name: location.name,
      court: String(location.court || '').trim().slice(0, 20),
      address: location.address
    };
    _this.data.currentLocation = Object.assign({}, nextLocation);
    var activityInfo = _this.data.activityInfo;
    activityInfo.location = Object.assign({}, nextLocation);
    _this.data.activityInfo = activityInfo;
    var markers = _this.createMarkers(activityInfo.location);
    _this.data.markers = markers;
    _this.deleteNoneElementsInArray(_this);
    _this.setData({
      activityInfo: activityInfo,
      currentLocation: _this.data.currentLocation,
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
      var index = this.data.durationColumns.indexOf(String(this.data.activityInfo.duration));
      if (index < 0) index = 3;
      this.setData({
        showDurationPickerFlag: true,
        durationDefaultIndex: index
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

})