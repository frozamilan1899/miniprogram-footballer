const defaultAvatarUrl = 'https://mmbiz.qpic.cn/mmbiz/icTdbqWNOwNRna42FI242Lcia07jQodd2FJGIYQfG0LAJGFxM4FbnQP6yfMxBgJ0F3YRqJCJ1aPAK2dQagdusBZg/0'
const localOpenIdKey = 'footballer_local_openid'

// 云环境停用期间的数据库占位实现：保证页面顶部 db.command 可用，
// 所有数据库调用统一走 fail/complete，避免页面因云环境失效而白屏。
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
    sharePicUrlKey: "sharePicUrl",
    avatarKey: "footballer_avatar_url",
    noteKey: "footballer_name_note",
    locationsKey: "footballer_locations",
    sceneIdList: [1007, 1008, 1014, 1017, 1036, 1044, 1096, 1107, 1158, 1160],
    shared: false,
    needAuthMsg: false,
    defaultAvatarUrl: defaultAvatarUrl,
    avatarUrl: defaultAvatarUrl
  },

  onLaunch: function (options) {
    console.log('app onLaunch option-----' + JSON.stringify(options));
    this.onJudgeEntryScene(options.scene);

    // 脱离云环境：使用本地稳定标识代替 openid
    this.globalData.openid = getLocalOpenId();
    this.globalData.avatarUrl = wx.getStorageSync(this.globalData.avatarKey) || defaultAvatarUrl;
    if (this.CallbackFn) {
      this.CallbackFn(this.globalData.openid);
    }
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
