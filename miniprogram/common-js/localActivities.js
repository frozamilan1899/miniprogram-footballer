// 本地活动读写封装：字段沿用 activities 集合结构，脱离云环境使用
const STORAGE_KEY = 'footballer_local_activities';

function getLocalOpenId() {
  const app = getApp();
  if (app && app.globalData) {
    if (app.globalData.cloudOpenId) return app.globalData.cloudOpenId;
    if (app.globalData.openid) return app.globalData.openid;
  }
  return wx.getStorageSync('footballer_local_openid') || '';
}

function getLocalActivities() {
  const activities = wx.getStorageSync(STORAGE_KEY);
  if (!Array.isArray(activities)) {
    return [];
  }
  return activities.slice().sort(function (a, b) {
    return (b.updateTime || 0) - (a.updateTime || 0);
  });
}

function saveLocalActivity(activity) {
  const activities = getLocalActivities();
  const record = Object.assign({}, activity);

  if (!record._id) {
    record._id = 'local_act_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }
  if (!record._openid) {
    record._openid = getLocalOpenId();
  }
  if (!record.updateTime) {
    record.updateTime = new Date().getTime();
  }
  if (!Array.isArray(record.referredOpenIds)) {
    record.referredOpenIds = [];
  }
  if (record.referredOpenIds.indexOf(record._openid) === -1) {
    record.referredOpenIds.push(record._openid);
  }

  const index = activities.findIndex(function (item) {
    return item._id === record._id;
  });
  if (index >= 0) {
    activities[index] = record;
  } else {
    activities.unshift(record);
  }
  wx.setStorageSync(STORAGE_KEY, activities);
  return record;
}

function deleteLocalActivity(id) {
  const activities = getLocalActivities();
  const remaining = activities.filter(function (item) {
    return item._id !== id;
  });
  wx.setStorageSync(STORAGE_KEY, remaining);
  return remaining.length < activities.length;
}

module.exports = {
  STORAGE_KEY: STORAGE_KEY,
  getLocalActivities: getLocalActivities,
  saveLocalActivity: saveLocalActivity,
  deleteLocalActivity: deleteLocalActivity
};
