// 云函数入口文件
const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

// 云函数入口函数：只返回身份字段，避免回传 event/context 导致序列化异常
exports.main = async function () {
  const wxContext = cloud.getWXContext()
  return {
    openid: wxContext.OPENID || '',
    appid: wxContext.APPID || '',
    unionid: wxContext.UNIONID || ''
  }
}
