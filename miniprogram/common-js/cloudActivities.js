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

function list() {
  return call('list');
}

function get(id) {
  return call('get', { _id: id });
}

// 附近页独立数据源：他人创建的活动，不写入共享缓存
function nearby() {
  return call('nearby');
}

function myFootprint() {
  return call('myFootprint');
}

function subscribe(id, options) {
  return call('subscribe', Object.assign({ _id: id }, options || {}));
}

// 从云端拉取全量活动并刷新本地缓存
function syncToCache() {
  return list().then(function (activities) {
    return writeCache(activities);
  });
}

function create(activity) {
  return call('create', activity).then(function (saved) {
    const cache = readCache().filter(function (item) { return item._id !== saved._id; });
    cache.unshift(saved);
    writeCache(cache);
    return saved;
  });
}

function update(activity) {
  return call('update', {
    _id: activity._id,
    subject: activity.subject,
    time: activity.time,
    showTime: activity.showTime,
    duration: activity.duration,
    expectedCount: activity.expectedCount,
    location: activity.location,
    signUpList: activity.signUpList,
    askForLeaveList: activity.askForLeaveList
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

function refreshOne(saved) {
  if (!saved || !saved._id) return;
  const cache = readCache();
  const index = cache.findIndex(function (item) { return item._id === saved._id; });
  if (index >= 0) {
    cache[index] = saved;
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

function clearMine() {
  return call('clearMine').then(function (res) {
    return syncToCache().then(function () { return res; });
  });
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
  myFootprint: myFootprint,
  subscribe: subscribe,
  syncToCache: syncToCache,
  create: create,
  update: update,
  remove: remove,
  signUp: signUp,
  askForLeave: askForLeave,
  removeMember: removeMember,
  clearMine: clearMine,
  importLocalActivities: importLocalActivities,
  isCloudReady: isCloudReady
};
