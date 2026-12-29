const util = require('./util.js');

// 场地导航：直接打开微信内置地图（用户可在微信地图内切换其他导航方式）
function openNavigation(location) {
  if (!location || typeof location.longitude !== 'number' || typeof location.latitude !== 'number') {
    wx.showToast({ title: '该场地暂无坐标', icon: 'none' });
    return;
  }
  wx.openLocation({
    latitude: location.latitude,
    longitude: location.longitude,
    name: util.venueText(location) || '活动场地',
    address: location.address || '',
    scale: 16
  });
}

module.exports = {
  openNavigation: openNavigation
};
