// 供环境共享调用方（新 AppID）获取用户 openid。
// 跨账号调用时 wxContext.OPENID 为空，调用方用户身份在 FROM_OPENID 中。
const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

exports.main = async (event, context) => {
  const wxContext = cloud.getWXContext()

  return {
    openid: wxContext.FROM_OPENID || wxContext.OPENID || '',
    appid: wxContext.FROM_APPID || wxContext.APPID || '',
    unionid: wxContext.FROM_UNIONID || wxContext.UNIONID || ''
  }
}
