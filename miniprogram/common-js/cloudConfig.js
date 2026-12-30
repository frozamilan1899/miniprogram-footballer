// 云开发环境配置：切换环境或升级套餐时只需改这一处，不要在业务代码里硬编码环境 ID
const localVersion = '2.0.3.0';

// 正式版读取线上版本号；开发版/体验版微信不返回版本号，回退到本地声明版本
function getAppVersion() {
  try {
    if (wx.getAccountInfoSync) {
      const mp = wx.getAccountInfoSync().miniProgram;
      if (mp && mp.envVersion === 'release' && mp.version) return mp.version;
    }
  } catch (e) {}
  return localVersion;
}

module.exports = {
  appVersion: localVersion,
  getAppVersion: getAppVersion,
  envId: 'footballer-dev-d4ggyq0ypd9125b86',
  // 订阅消息模板（与 cloudfunctions/activities/config.js 保持一致）
  subscribeTemplates: {
    progress: '9pBjK8fdwRqcjTXBvgL7ueMpQnSiq_xvw8caYB08hTg',
    cancel: 'GpsR26bk9DN8Z_oEQB2X0XiWtQRLj56oXaAKyqFDVjc'
  }
};
