// 场地导航：小程序内可打开微信内置地图，或复制场地信息供高德/百度/苹果地图使用
function openNavigation(location) {
  if (!location || typeof location.longitude !== 'number' || typeof location.latitude !== 'number') {
    wx.showToast({ title: '该场地暂无坐标', icon: 'none' });
    return;
  }
  const name = location.name || '活动场地';
  const address = location.address || '';
  wx.showActionSheet({
    itemList: ['微信地图导航', '复制场地信息（用于高德/百度/苹果地图）'],
    success: function (res) {
      if (res.tapIndex === 0) {
        wx.openLocation({
          latitude: location.latitude,
          longitude: location.longitude,
          name: name,
          address: address,
          scale: 16
        });
      } else if (res.tapIndex === 1) {
        const text = name + (address ? ' ' + address : '') + ' 坐标：' + location.longitude + ',' + location.latitude;
        wx.setClipboardData({
          data: text,
          success: function () {
            wx.showToast({ title: '已复制，可粘贴到地图 App', icon: 'none' });
          }
        });
      }
    }
  });
}

module.exports = {
  openNavigation: openNavigation
};
