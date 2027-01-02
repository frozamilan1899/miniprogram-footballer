// 云端活动数据访问封装：云端为权威数据源，本地缓存仅用于同步读取与离线展示
const CACHE_KEY = 'footballer_local_activities';
const util = require('./util.js');
const activityTypes = require('./activityTypes.js');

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

// 找球场（2.0.4.1）：查询聚合场地库，按距离排序分页返回
function venueSearch(options) {
  return call('venueSearch', options || {});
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
// 云端是权威数据源，但尚未上云的本地活动（local_act_）不能被整份覆盖抹掉：
// 它们只在登录成功后的 importLocalOnce 里上云，若 login 失败或与本次同步竞态，
// 覆盖即等于永久丢失。保留后由 importLocalActivities 继续上传，上传成功才被云端 ID 取代。
function syncToCache() {
  const all = [];
  function load(skip) {
    return list({ skip: skip, limit: 100 }).then(function (res) {
      const items = (res && res.items) || [];
      all.push.apply(all, items);
      if (res && res.hasMore && items.length && all.length < 2000) {
        return load(skip + items.length);
      }
      return writeCacheWithPending(all);
    });
  }
  return load(0);
}

// 用云端结果重建缓存，同时保留仍待上云的本地活动
function writeCacheWithPending(cloudItems) {
  const list = Array.isArray(cloudItems) ? cloudItems : [];
  const pending = readCache().filter(function (item) {
    return item && String(item._id || '').indexOf('local_act_') === 0;
  });
  if (!pending.length) return writeCache(list);

  const cloudIds = {};
  list.forEach(function (item) {
    if (item && item._id) cloudIds[item._id] = true;
  });
  const kept = pending.filter(function (item) { return !cloudIds[item._id]; });
  return writeCache(list.concat(kept));
}

// 兼容服务端校验：subject 为必填旧字段，lite 下统一由场地名派生（旧版也能正常显示标题）
function create(activity) {
  const payload = Object.assign({}, activity, {
    subject: util.activityTitle(activity),
    activityType: activityTypes.normalize(activity.activityType) || activityTypes.DEFAULT_TYPE
  });
  return call('create', payload).then(function (saved) {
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
    subject: util.activityTitle(activity),
    activityType: activityTypes.normalize(activity.activityType) || activityTypes.DEFAULT_TYPE,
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

// 批量删除自己发布的活动（清理已结束活动用）：一次云调用删多场，返回 { removed, failed }
function removeBatch(ids) {
  const list = Array.isArray(ids) ? ids.filter(Boolean) : [];
  if (!list.length) return Promise.resolve({ removed: [], failed: [] });
  return call('removeBatch', { ids: list }).then(function (res) {
    const removed = (res && res.removed) || [];
    if (removed.length) {
      const removedMap = {};
      removed.forEach(function (id) { removedMap[id] = true; });
      writeCache(readCache().filter(function (item) { return !removedMap[item._id]; }));
    }
    return { removed: removed, failed: (res && res.failed) || [] };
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

// 写操作返回的是脱敏视图（非发布者不含 _openid / version，名单不含他人 openid），
// 合并缓存中已有的同名字段，避免把权限判断、版本号与名单身份从缓存里抹掉。
// 缓存是备份导出的数据源，抹掉他人 openid 会让备份恢复不出原始名单。
function refreshOne(saved) {
  if (!saved || !saved._id) return;
  const cache = readCache();
  const index = cache.findIndex(function (item) { return item._id === saved._id; });
  if (index >= 0) {
    const old = cache[index] || {};
    const merged = Object.assign({}, old, saved);
    if (!saved._openid && old._openid) merged._openid = old._openid;
    if (saved.version === undefined && old.version !== undefined) merged.version = old.version;
    if (Array.isArray(saved.signUpList)) {
      merged.signUpList = keepMemberIdentity(old.signUpList, saved.signUpList);
    }
    if (Array.isArray(saved.askForLeaveList)) {
      merged.askForLeaveList = keepMemberIdentity(old.askForLeaveList, saved.askForLeaveList);
    }
    cache[index] = merged;
  } else {
    // 缓存里没有该活动且返回的是脱敏视图（无 _openid）时不新增：
    // 半份文档会污染离线缓存与「我发布的」统计，等下次 syncToCache 拉权威数据
    if (!saved._openid) return;
    cache.unshift(saved);
  }
  writeCache(cache);
}

// 脱敏名单回填身份：新视图只给展示名与 mine 标记，按展示名从旧缓存里找回 openid，
// 找回时优先匹配本人条目；找不到的保持无身份（与历史无名条目一致，发布者可管理）。
// 一个旧 openid 只能被认领一次：同一活动里出现同名多人时，若把两条都填成同一个 openid，
// 备份导出再恢复会按 openid 去重，静默丢掉其中一人。
function keepMemberIdentity(oldList, newList) {
  const old = Array.isArray(oldList) ? oldList : [];
  const claimed = {};
  const result = newList.map(function (m) { return m; });
  let identity = '';
  try {
    const app = getApp();
    identity = (app && app.globalData && (app.globalData.cloudOpenId || app.globalData.openid)) || '';
  } catch (e) {}

  function claim(member, preferOpenid) {
    if (!member || member.openid) return '';
    const content = String(member.content || '');
    let fallback = '';
    for (let i = 0; i < old.length; i++) {
      const o = old[i];
      if (!o || !o.openid || claimed[o.openid]) continue;
      if (String(o.content || '') !== content) continue;
      // 本人条目优先认领自己原来的那条，避免与同名他人互相抢身份
      if (preferOpenid && o.openid === preferOpenid) {
        claimed[o.openid] = true;
        return o.openid;
      }
      if (!fallback) fallback = o.openid;
    }
    if (fallback) {
      claimed[fallback] = true;
      return fallback;
    }
    return '';
  }

  newList.forEach(function (m, index) {
    if (!m || !m.mine) return;
    const openid = claim(m, identity);
    if (openid) result[index] = Object.assign({}, m, { openid: openid });
  });
  newList.forEach(function (m, index) {
    if (!m || m.mine) return;
    const openid = claim(m, '');
    if (openid) result[index] = Object.assign({}, m, { openid: openid });
  });

  return result;
}

function importBatch(items) {
  return call('importBatch', { items: items });
}

// 归一化待上云活动的身份字段：本地标识（local_ 前缀或本地兜底 openid）统一换成真实云身份，
// 否则云端按真实 OPENID 校验名单时会把本人条目判成他人而丢弃。
// 他人 openid 与历史邀请关系原样保留：这是恢复历史数据，不是代填。
function normalizePendingIdentity(items) {
  const app = getApp();
  const identity = (app && app.globalData && app.globalData.cloudOpenId) || '';
  if (!identity || !Array.isArray(items)) return items;
  let localId = '';
  try { localId = wx.getStorageSync('footballer_local_openid') || ''; } catch (e) {}
  function mapId(value) {
    const oid = String(value || '');
    if (!oid) return '';
    return (oid.indexOf('local_') === 0 || (!!localId && oid === localId)) ? identity : oid;
  }
  return items.map(function (item) {
    if (!item) return item;
    const next = Object.assign({}, item);
    next._openid = identity;
    const referred = (Array.isArray(item.referredOpenIds) ? item.referredOpenIds : [])
      .map(mapId)
      .filter(Boolean);
    if (referred.indexOf(identity) === -1) referred.push(identity);
    next.referredOpenIds = referred;
    ['signUpList', 'askForLeaveList'].forEach(function (key) {
      if (!Array.isArray(next[key])) return;
      next[key] = next[key].map(function (m) {
        if (!m) return m;
        const oid = mapId(m.openid);
        return oid === String(m.openid || '') ? m : Object.assign({}, m, { openid: oid });
      });
    });
    return next;
  });
}

// 分批把待上云活动写入云端（每批 30 条），并从缓存里替换掉旧的本地 ID
function importPending(pending) {
  const list = normalizePendingIdentity(pending);
  const BATCH_SIZE = 30;
  let chain = Promise.resolve();
  for (let i = 0; i < list.length; i += BATCH_SIZE) {
    const batch = list.slice(i, i + BATCH_SIZE);
    chain = chain.then(function () {
      const payloads = batch.map(function (item) {
        return {
          // 带原云端 _id 恢复：他人足迹快照与分享链接仍指向同一场活动；云端已存在则跳过不重复创建
          _id: item._id,
          subject: util.activityTitle(item),
          activityType: activityTypes.normalize(item.activityType),
          time: item.time,
          showTime: item.showTime,
          duration: item.duration,
          expectedCount: item.expectedCount || 0,
          location: item.location || {},
          signUpList: item.signUpList || [],
          askForLeaveList: item.askForLeaveList || [],
          referredOpenIds: item.referredOpenIds || []
        };
      });
      return importBatch(payloads).then(function (res) {
        const saved = (res && res.created) || [];
        const oldIds = {};
        batch.forEach(function (b) { if (b && b._id) oldIds[b._id] = true; });
        // 每批成功后一次性替换缓存，避免中途失败时重复上云
        const cache = readCache().filter(function (c) { return !oldIds[c._id]; });
        saved.forEach(function (s) { cache.unshift(s); });
        writeCache(cache);
        return saved;
      });
    });
  }
  return chain;
}

// 把尚未上云的本地活动分批导入云端（每批 30 条），并刷新缓存为云端正式 ID
function importLocalActivities() {
  const locals = readCache();
  const pending = locals.filter(function (item) {
    return item && String(item._id || '').indexOf('local_act_') === 0;
  });
  if (!pending.length) return syncToCache();
  return importPending(pending).then(function () {
    return syncToCache();
  });
}

// 备份恢复：备份里云端已不存在的「我发布的」活动重新上云；
// 云端仍存在的活动以云端为准不覆盖，他人活动一律不重建（避免变成我发布的副本）。返回重新上云的活动列表
function restoreActivitiesFromBackup(backupActivities) {
  const backup = Array.isArray(backupActivities) ? backupActivities : [];
  const app = getApp();
  const identity = (app && app.globalData && app.globalData.cloudOpenId) || '';
  let localId = '';
  try { localId = wx.getStorageSync('footballer_local_openid') || ''; } catch (e) {}
  function isMine(item) {
    const owner = String((item && item._openid) || '');
    if (!owner) return true;
    if (owner.indexOf('local_') === 0) return true;
    if (localId && owner === localId) return true;
    return !!identity && owner === identity;
  }
  return syncToCache().then(function () {
    // 只统计真正的云端 ID：syncToCache 会保留未上云的 local_act_，
    // 若把它们也算作「云端已存在」，备份里同 ID 的活动会被跳过而永不恢复
    const cloudIds = {};
    readCache().forEach(function (c) {
      const id = String((c && c._id) || '');
      if (id && id.indexOf('local_act_') !== 0) cloudIds[id] = true;
    });
    const pending = backup.filter(function (item) {
      if (!item || !item.time) return false;
      if (item._id && cloudIds[item._id]) return false;
      return isMine(item);
    });
    if (!pending.length) return [];
    return importPending(pending);
  }).then(function (saved) {
    return syncToCache().then(function () { return saved; });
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
  venueSearch: venueSearch,
  get: get,
  manage: manage,
  myFootprint: myFootprint,
  backfillFootprints: backfillFootprints,
  subscribe: subscribe,
  syncToCache: syncToCache,
  create: create,
  update: update,
  remove: remove,
  removeBatch: removeBatch,
  signUp: signUp,
  askForLeave: askForLeave,
  removeMember: removeMember,
  rename: rename,
  clearMine: clearMine,
  importLocalActivities: importLocalActivities,
  restoreActivitiesFromBackup: restoreActivitiesFromBackup,
  isCloudReady: isCloudReady
};
