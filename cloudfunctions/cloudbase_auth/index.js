const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

// 环境共享鉴权入口：使用方小程序初始化共享云实例时会调用本函数。
// 返回 errCode: 0 表示允许访问，auth 为透传给安全规则的自定义信息。
exports.main = async (event, context) => {
  const wxContext = cloud.getWXContext()
  console.log('cloudbase_auth event', event)
  console.log('cloudbase_auth context', wxContext)

  return {
    errCode: 0,
    errMsg: '',
    auth: JSON.stringify({
      appid: wxContext.FROM_APPID || wxContext.APPID || '',
      openid: wxContext.FROM_OPENID || wxContext.OPENID || ''
    })
  }
}
