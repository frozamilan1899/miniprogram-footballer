// 云端活动数据访问封装：云端为权威数据源，本地缓存仅用于同步读取与离线展示
const CACHE_KEY = 'footballer_local_activities';

function writeCache(activities) {
  const list = Array.isArray(activities) ? activities : [];
  wx.setStorageSync(CACHE_KEY, list);
  return list;
}

function readCache() {
  const list = wx.getStorageSync(CACHE_KEY);
  return Array.isArray(list) ? list : [];
}

function call(action, data) {
  const payload = Object.assign({ action: action }, data || {});
  return wx.cloud.callFunction({
    name: 'activities',
    data: payload
  }).then(function (res) {
    const result = res && res.result;
    if (!result || !result.ok) {
      throw new Error((result && result.error) || '云端操作失败');
    }
    return result.data;
  });
}

// 首页真分页：每次从云端按 20 条拉取，返回 { items, hasMore, total }
function list(options) {
  return call('list', options || {});
}

function get(id) {
  return call('get', { _id: id });
}

// 编辑页管理视图：仅发布者可拿到含名单 openid 与 version 的完整活动
function manage(id) {
  return call('manage', { _id: id });
}

// 附近页真分页：云端按距离/时间筛选后返回 { items, hasMore, total }
function nearby(options) {
  return call('nearby', options || {});
}

function myFootprint() {
  return call('myFootprint');
}

function backfillFootprints() {
  return call('backfillFootprints');
}

function subscribe(id, options) {
  return call('subscribe', Object.assign({ _id: id }, options || {}));
}

// 分页拉取全量活动写入本地缓存（供离线展示与统计）
function syncToCache() {
  const all = [];
  function load(skip) {
    return list({ skip: skip, limit: 100 }).then(function (res) {
      const items = (res && res.items) || [];
      all.push.apply(all, items);
      if (res && res.hasMore && items.length && all.length < 2000) {
        return load(skip + items.length);
      }
      return writeCache(all);
    });
  }
  return load(0);
}

function create(activity) {
  return call('create', activity).then(function (saved) {
    const cache = readCache().filter(function (item) { return item._id !== saved._id; });
    cache.unshift(saved);
    writeCache(cache);
    return saved;
  });
}

// 增量保存：只提交活动字段与名单 ops，不整份提交名单，避免覆盖期间新增的报名/请假
function update(activity, options) {
  const opts = options || {};
  return call('update', {
    _id: activity._id,
    baseVersion: activity.version || 0,
    memberOps: Array.isArray(opts.memberOps) ? opts.memberOps : [],
    subject: activity.subject,
    time: activity.time,
    showTime: activity.showTime,
    duration: activity.duration,
    expectedCount: activity.expectedCount,
    location: activity.location
  }).then(function (saved) {
    refreshOne(saved);
    return saved;
  });
}

function remove(id) {
  return call('remove', { _id: id }).then(function (res) {
    writeCache(readCache().filter(function (item) { return item._id !== id; }));
    return res;
  });
}

function signUp(id, content) {
  return call('signUp', { _id: id, content: content }).then(function (saved) {
    refreshOne(saved);
    return saved;
  });
}

function askForLeave(id, content) {
  return call('askForLeave', { _id: id, content: content }).then(function (saved) {
    refreshOne(saved);
    return saved;
  });
}

function removeMember(id, targetOpenId, targetContent) {
  return call('removeMember', {
    _id: id,
    targetOpenId: targetOpenId || '',
    targetContent: targetContent || ''
  }).then(function (saved) {
    refreshOne(saved);
    return saved;
  });
}

// 修改本人在名单中的展示名（只改自己那一条，不改变报名/请假归属）
function rename(id, content) {
  return call('rename', { _id: id, content: content }).then(function (saved) {
    refreshOne(saved);
    return saved;
  });
}

// 写操作返回的是脱敏视图（非发布者不含 _openid / version），合并缓存中已有的同名字段，
// 避免把权限判断与版本号从缓存里抹掉
function refreshOne(saved) {
  if (!saved || !saved._id) return;
  const cache = readCache();
  const index = cache.findIndex(function (item) { return item._id === saved._id; });
  if (index >= 0) {
    const old = cache[index] || {};
    const merged = Object.assign({}, old, saved);
    if (!saved._openid && old._openid) merged._openid = old._openid;
    if (saved.version === undefined && old.version !== undefined) merged.version = old.version;
    cache[index] = merged;
  } else {
    cache.unshift(saved);
  }
  writeCache(cache);
}

function importBatch(items) {
  return call('importBatch', { items: items });
}

// 把尚未上云的本地活动分批导入云端（每批 30 条），并刷新缓存为云端正式 ID
function importLocalActivities() {
  const locals = readCache();
  const pending = locals.filter(function (item) {
    return item && String(item._id || '').indexOf('local_act_') === 0;
  });
  // 归一化尚未上云的本地活动身份字段，避免备份恢复后残留 local_ 标识
  const app = getApp();
  const identity = (app && app.globalData && app.globalData.cloudOpenId) || '';
  if (identity) {
    let changed = false;
    pending.forEach(function (item) {
      if (item._openid !== identity) {
        item._openid = identity;
        changed = true;
      }
      if (Array.isArray(item.referredOpenIds) && item.referredOpenIds.indexOf(identity) === -1) {
        item.referredOpenIds = [identity];
        changed = true;
      }
    });
    if (changed) writeCache(locals);
  }
  const BATCH_SIZE = 30;
  let chain = Promise.resolve();
  for (let i = 0; i < pending.length; i += BATCH_SIZE) {
    const batch = pending.slice(i, i + BATCH_SIZE);
    chain = chain.then(function () {
      const payloads = batch.map(function (item) {
        return {
          subject: item.subject,
          time: item.time,
          showTime: item.showTime,
          duration: item.duration,
          expectedCount: item.expectedCount || 0,
          location: item.location || {},
          signUpList: item.signUpList || [],
          askForLeaveList: item.askForLeaveList || []
        };
      });
      return importBatch(payloads).then(function (res) {
        const saved = (res && res.created) || [];
        const oldIds = {};
        batch.forEach(function (b) { oldIds[b._id] = true; });
        // 每批成功后一次性替换缓存，避免中途失败时重复上云
        const cache = readCache().filter(function (c) { return !oldIds[c._id]; });
        saved.forEach(function (s) { cache.unshift(s); });
        writeCache(cache);
        return saved;
      });
    });
  }
  return chain.then(function () {
    return syncToCache();
  });
}

// 只删除自己创建的云端活动与自己的足迹；清空标记由 userSettings 云函数写入，调用方随后统一 syncToCache
function clearMine() {
  return call('clearMine');
}

function isCloudReady() {
  const app = getApp();
  return !!(app && app.globalData && app.globalData.cloudReady);
}

module.exports = {
  CACHE_KEY: CACHE_KEY,
  readCache: readCache,
  writeCache: writeCache,
  call: call,
  list: list,
  nearby: nearby,
  get: get,
  manage: manage,
  myFootprint: myFootprint,
  backfillFootprints: backfillFootprints,
  subscribe: subscribe,
  syncToCache: syncToCache,
  create: create,
  update: update,
  remove: remove,
  signUp: signUp,
  askForLeave: askForLeave,
  removeMember: removeMember,
  rename: rename,
  clearMine: clearMine,
  importLocalActivities: importLocalActivities,
  isCloudReady: isCloudReady
};
