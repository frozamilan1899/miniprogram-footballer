// 云开发环境配置：切换环境或升级套餐时只需改这一处，不要在业务代码里硬编码环境 ID
module.exports = {
  appVersion: '2.0.1.0',
  envId: 'footballer-dev-d4ggyq0ypd9125b86',
  // 订阅消息模板（与 cloudfunctions/activities/config.js 保持一致）
  subscribeTemplates: {
    progress: '9pBjK8fdwRqcjTXBvgL7ueMpQnSiq_xvw8caYB08hTg',
    cancel: 'GpsR26bk9DN8Z_oEQB2X0XiWtQRLj56oXaAKyqFDVjc'
  }
};
