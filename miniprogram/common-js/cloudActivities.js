// 云端活动数据访问封装：所有读写经 activities 云函数，客户端集合权限为 ADMINWRITE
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

function create(activity) {
  return call('create', activity);
}

function update(activity) {
  return call('update', activity);
}

function remove(id) {
  return call('remove', { _id: id });
}

function signUp(id, content) {
  return call('signUp', { _id: id, content: content });
}

function askForLeave(id, content) {
  return call('askForLeave', { _id: id, content: content });
}

function removeMember(id, targetOpenId) {
  return call('removeMember', { _id: id, targetOpenId: targetOpenId });
}

module.exports = {
  call: call,
  list: list,
  create: create,
  update: update,
  remove: remove,
  signUp: signUp,
  askForLeave: askForLeave,
  removeMember: removeMember
};
