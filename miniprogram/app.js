const defaultAvatarUrl = 'https://mmbiz.qpic.cn/mmbiz/icTdbqWNOwNRna42FI242Lcia07jQodd2FJGIYQfG0LAJGFxM4FbnQP6yfMxBgJ0F3YRqJCJ1aPAK2dQagdusBZg/0'
const localOpenIdKey = 'footballer_local_openid'
const cloudConfig = require('./common-js/cloudConfig.js')

// 云端尚未接管数据前的数据库占位实现：保证页面顶部 db.command 可用，
// 所有数据库调用统一走 fail/complete，避免页面白屏；后续迁云时替换为 wx.cloud.database()。
function createOfflineDb() {
  const command = new Proxy({}, {
    get: function (target, prop) {
      return function () {
        return { $command: String(prop), args: Array.prototype.slice.call(arguments) };
      };
    }
  });

  function invoke(options, method) {
    const err = { errMsg: 'cloud environment unavailable: ' + method };
    if (options && typeof options.fail === 'function') {
      options.fail(err);
    }
    if (options && typeof options.complete === 'function') {
      options.complete(err);
    }
  }

  function createQuery() {
    const query = {};
    ['where', 'orderBy', 'limit', 'skip', 'field'].forEach(function (name) {
      query[name] = function () {
        return query;
      };
    });
    ['get', 'count', 'add', 'set', 'update', 'remove'].forEach(function (name) {
      query[name] = function (options) {
        invoke(options, name);
      };
    });
    return query;
  }

  return {
    command: command,
    collection: function () {
      const coll = createQuery();
      coll.doc = function () {
        return createQuery();
      };
      return coll;
    }
  };
}

function getLocalOpenId() {
  let openid = wx.getStorageSync(localOpenIdKey);
  if (!openid) {
    openid = 'local_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
    wx.setStorageSync(localOpenIdKey, openid);
  }
  return openid;
}

App({

  globalData: {
    db: createOfflineDb(),
    openid: "",
    previousActivitiesInfoKey: "previousActivitiesInfo",
    avatarKey: "footballer_avatar_url",
    noteKey: "footballer_name_note",
    locationsKey: "footballer_locations",
    sceneIdList: [1007, 1008, 1014, 1017, 1036, 1044, 1096, 1107, 1158, 1160],
    shared: false,
    needAuthMsg: false,
    defaultAvatarUrl: defaultAvatarUrl,
    avatarUrl: defaultAvatarUrl,
    cloudEnvId: cloudConfig.envId,
    cloudReady: false,
    cloudOpenId: ''
  },

  onLaunch: function (options) {
    console.log('app onLaunch option-----' + JSON.stringify(options));
    this.onJudgeEntryScene(options.scene);

    // 初始化新云开发环境；失败时仅记录，不阻断本地单机版运行
    try {
      if (wx.cloud && cloudConfig.envId) {
        wx.cloud.init({
          env: cloudConfig.envId,
          traceUser: true
        });
        this.fetchCloudOpenId();
      }
    } catch (err) {
      console.error('cloud init failed:', err);
      this.globalData.cloudReady = false;
    }

    // 云端 openid 尚未启用期间，使用本地稳定标识兜底
    this.globalData.openid = getLocalOpenId();
    this.globalData.avatarUrl = wx.getStorageSync(this.globalData.avatarKey) || defaultAvatarUrl;
    if (this.CallbackFn) {
      this.CallbackFn(this.globalData.openid);
    }
  },

  fetchCloudOpenId: function () {
    var that = this;
    wx.cloud.callFunction({
      name: 'login',
      success: function (res) {
        var openid = res && res.result && res.result.openid;
        if (openid) {
          that.globalData.cloudOpenId = openid;
          that.globalData.openid = openid;
          console.log('cloud openid ready');
          if (that.CallbackFn) that.CallbackFn(openid);
          var pages = getCurrentPages();
          for (var i = 0; i < pages.length; i++) {
            if (pages[i].refreshPublisher) pages[i].refreshPublisher();
            if (pages[i].route === 'pages/activity/activity' && pages[i].onQuery) {
              pages[i].onQuery(pages[i]);
            }
          }
        }
        // 云函数可调用即视为云端就绪；公开只读的 list 不依赖 openid
        that.globalData.cloudReady = true;
        that.resumeAfterCloudReady();
      },
      fail: function (err) {
        console.warn('login cloud function not deployed yet:', err && err.errMsg);
      }
    });
  },

  // 登录就绪后的启动同步：先补传登录前导入的备份（若有），再做设置同步与本地活动导入
  resumeAfterCloudReady: function () {
    var that = this;
    var backupRestore = require('./common-js/backupRestore.js');
    backupRestore.resumePendingRestore().then(function () {
      that.syncUserSettings();
      that.importLocalOnce();
    }).catch(function (err) {
      console.warn('resume pending restore failed:', err);
      that.syncUserSettings();
      that.importLocalOnce();
    });
  },

  syncUserSettings: function () {
    var cloudUserSettings = require('./common-js/cloudUserSettings.js');
    cloudUserSettings.syncFromCloud().then(function () {
      var pages = getCurrentPages();
      for (var i = 0; i < pages.length; i++) {
        var p = pages[i];
        if (p.route === 'pages/activity/activity' && p.queryAvatarUrl) p.queryAvatarUrl(p);
        if (p.route === 'pages/mine/mine' && p.queryNoteRecord) p.queryNoteRecord(p);
        if (p.route === 'pages/mine/mine' && p.refreshSettings) p.refreshSettings();
        if (p.route === 'pages/location/location' && p.queryLocationRecord) p.queryLocationRecord(p);
        if (p.route === 'pages/note/note' && p.queryNoteRecord) p.queryNoteRecord(p);
        if (p.route === 'pages/preferences/preferences' && p.loadPreferences) p.loadPreferences();
        if (p.route === 'pages/editActivity/editActivity' && p.queryNoteRecord) p.queryNoteRecord(p);
      }
    });
  },

  importLocalOnce: function () {
    var cloudActivities = require('./common-js/cloudActivities.js');
    cloudActivities.importLocalActivities().then(function (list) {
      console.log('cloud activities synced:', list.length);
      var pages = getCurrentPages();
      for (var i = 0; i < pages.length; i++) {
        if (pages[i].route === 'pages/activity/activity' && pages[i].onQuery) {
          pages[i].onQuery(pages[i]);
        }
      }
    }).catch(function (err) {
      console.warn('import local activities failed:', err);
    });
  },

  onShow: function (options) {
    console.log('app onLaunch option-----' + JSON.stringify(options));
    this.onJudgeEntryScene(options.scene);
    this.checkIfNeedAuthMsg(options.scene);
  },

  onJudgeEntryScene: function(sceneId) {
    //从转发场景进入, sceneIdList包含所有转发场景值
    if (-1 != this.globalData.sceneIdList.indexOf(sceneId)) {
      this.globalData.shared = true;
    } else {
      this.globalData.shared = false;
    }
  },

  checkIfNeedAuthMsg: function(sceneId) {
    console.log('check if need auth message');
    if (sceneId == '1014' || sceneId == '1107') {
      console.log('yes, auth');
      this.globalData.needAuthMsg = true;
    } else {
      console.log('no, skip');
      this.globalData.needAuthMsg = false;
    }
  }
})
