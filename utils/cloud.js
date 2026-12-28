// 云开发配置：
// 1. 直接使用自己的云开发环境：RESOURCE_ENV 填自己的云环境 ID，RESOURCE_APPID 留空。
// 2. 使用环境共享（资源方小程序共享云环境）：RESOURCE_APPID 填资源方 AppID，RESOURCE_ENV 填资源方环境 ID。
var RESOURCE_APPID = "";
var RESOURCE_ENV = "YOUR_CLOUD_ENV_ID";

var cloudInstance = null;
var initPromise = null;
var ready = false;

function getInstance() {
  if (!cloudInstance) {
    if (RESOURCE_APPID) {
      cloudInstance = new wx.cloud.Cloud({
        resourceAppid: RESOURCE_APPID,
        resourceEnv: RESOURCE_ENV
      });
    } else {
      wx.cloud.init({
        env: RESOURCE_ENV,
        traceUser: true
      });
      cloudInstance = wx.cloud;
    }
  }
  return cloudInstance;
}

function init() {
  if (initPromise) return initPromise;
  var instance = getInstance();
  if (instance === wx.cloud) {
    ready = true;
    initPromise = Promise.resolve(instance);
    return initPromise;
  }
  initPromise = instance.init().then(function () {
    ready = true;
    return instance;
  }, function (err) {
    initPromise = null;
    ready = false;
    cloudInstance = null;
    throw err;
  });
  return initPromise;
}

// 仅用于已经确认初始化完成后的场景（例如 ensureUser 之后、init 之后的回调内）。
function database() {
  if (!ready) {
    throw new Error("云环境尚未初始化完成");
  }
  return getInstance().database();
}

function getDatabase() {
  return init().then(function (instance) {
    return instance.database();
  });
}

function callFunction(options) {
  return init().then(function (instance) {
    return instance.callFunction(options);
  });
}

module.exports = {
  RESOURCE_APPID: RESOURCE_APPID,
  RESOURCE_ENV: RESOURCE_ENV,
  init: init,
  ready: init,
  database: database,
  getDatabase: getDatabase,
  callFunction: callFunction
};
