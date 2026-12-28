var cloud = require("./utils/cloud.js");

function isLoggedInUser(user) {
  return !!(user && user.wxInfo && !user.wxInfo.isGuest);
}

App({
  onLaunch: function () {
    cloud.init().catch(function (err) {
      console.error("云环境初始化失败", err);
    });
    this.ensureUser().catch(function (err) {
      console.error("初始化用户失败", err);
    });
  },

  // 返回当前用户：已登录用户或本地游客。只有确认查无云端资料时才缓存游客，
  // 网络失败不覆盖已有进度，并允许下次重试。
  // 云开发通过环境共享访问，进入业务前先等共享云实例初始化完成。
  ensureUser: function () {
    var that = this;
    return cloud.ready().then(function () {
      return that.prepareUser();
    }, function (err) {
      console.log("云环境不可用，使用游客模式", err);
      var current = wx.getStorageSync("userInfo");
      if (isLoggedInUser(current)) return current;
      return current && current.wxInfo ? current : that.createGuest("", false, current);
    });
  },

  prepareUser: function () {
    var cached = wx.getStorageSync("userInfo");
    if (cached && cached.wxInfo && !cached.wxInfo.isGuest) {
      if (this._profileSyncing) return this._profileSyncing;
      var openid = cached.openid || cached.wxInfo._openid || wx.getStorageSync("openid") || "";
      if (!openid) return Promise.resolve(cached);
      var that = this;
      this._profileSyncing = this.fetchProfile(openid).then(function (profile) {
        that._profileSyncing = null;
        var latest = wx.getStorageSync("userInfo");
        var base = isLoggedInUser(latest) ? latest : cached;
        if (!profile || !profile.wxInfo) return base;
        var cloud = profile.wxInfo;
        var local = base.wxInfo;
        var cloudPass = Number(cloud.pass);
        var localPass = Number(local.pass);
        cloud.pass = Math.max(
          isFinite(cloudPass) && cloudPass > 0 ? Math.floor(cloudPass) : 1,
          isFinite(localPass) && localPass > 0 ? Math.floor(localPass) : 1
        );
        var localCredit = Number(local.credit);
        if (isFinite(localCredit) && localCredit >= 0) {
          cloud.credit = Math.floor(localCredit);
        }
        cloud.nickName = local.nickName || cloud.nickName || "诗友";
        var merged = {
          wxInfo: cloud,
          openid: openid
        };
        wx.setStorageSync("userInfo", merged);
        return merged;
      }, function () {
        that._profileSyncing = null;
        var latest = wx.getStorageSync("userInfo");
        return isLoggedInUser(latest) ? latest : cached;
      });
      return this._profileSyncing;
    }
    if (cached && cached.wxInfo && cached.wxInfo.isGuest && cached.profileChecked) {
      return Promise.resolve(cached);
    }
    if (this._userReady) {
      return this._userReady;
    }
    if (cached && cached.wxInfo && cached.wxInfo.isGuest &&
        this._lastInitFailedAt && Date.now() - this._lastInitFailedAt < 15000) {
      return Promise.resolve(cached);
    }
    var that = this;
    this._userReady = this.initUser(cached).then(function (user) {
      that._userReady = null;
      if (user && user.wxInfo && user.wxInfo.isGuest && !user.profileChecked) {
        that._lastInitFailedAt = Date.now();
      } else {
        that._lastInitFailedAt = 0;
      }
      return user;
    }, function (err) {
      that._userReady = null;
      that._lastInitFailedAt = Date.now();
      throw err;
    });
    return this._userReady;
  },

  initUser: function (cached) {
    var that = this;
    return new Promise(function (resolve) {
      var handleOpenid = function (openid) {
        if (!openid) {
          var current = wx.getStorageSync("userInfo");
          if (isLoggedInUser(current)) {
            resolve(current);
            return;
          }
          resolve(current && current.wxInfo ? current : that.createGuest("", false, current));
          return;
        }
        that.fetchProfile(openid).then(function (profile) {
          var latest = wx.getStorageSync("userInfo");
          if (isLoggedInUser(latest)) {
            resolve(latest);
            return;
          }
          var guestSource = latest && latest.wxInfo && latest.wxInfo.isGuest ? latest : cached;
          if (profile) {
            if (guestSource && guestSource.wxInfo && guestSource.wxInfo.isGuest) {
              that.mergeGuestProgress(profile.wxInfo, guestSource.wxInfo);
            }
            wx.setStorageSync("userInfo", profile);
            resolve(profile);
          } else {
            resolve(that.createGuest(openid, true, guestSource));
          }
        }).catch(function (err) {
          console.log("查询用户信息失败，保留当前游客进度", err);
          var current = wx.getStorageSync("userInfo");
          if (isLoggedInUser(current)) {
            resolve(current);
            return;
          }
          resolve(current && current.wxInfo ? current : that.createGuest(openid, false, current));
        });
      };

      var cachedOpenid = wx.getStorageSync("openid") || (cached && cached.openid) || "";
      if (cachedOpenid) {
        handleOpenid(cachedOpenid);
        return;
      }
      cloud.callFunction({
        name: 'getOpenidShared',
        data: {}
      }).then(function (res) {
        var openid = res && res.result && res.result.openid;
        if (openid) wx.setStorageSync("openid", openid);
        handleOpenid(openid || "");
      }).catch(function (err) {
        console.log("获取openid失败，暂时使用游客模式", err);
        var current = wx.getStorageSync("userInfo");
        if (isLoggedInUser(current)) {
          resolve(current);
          return;
        }
        resolve(current && current.wxInfo ? current : that.createGuest("", false, current));
      });
    });
  },

  fetchProfile: function (openid) {
    return cloud.database().collection("user_info").where({
      _openid: openid
    }).limit(20).get().then(function (res) {
      var list = (res && res.data) || [];
      if (!list.length) return null;
      var toScore = function (doc) {
        var passNum = Number(doc.pass);
        var creditNum = Number(doc.credit);
        return [
          isFinite(passNum) && passNum > 0 ? Math.floor(passNum) : 1,
          isFinite(creditNum) && creditNum >= 0 ? Math.floor(creditNum) : 0
        ];
      };
      var best = list[0];
      var bestScore = toScore(best);
      for (var i = 1; i < list.length; i++) {
        var score = toScore(list[i]);
        if (score[0] > bestScore[0] ||
            (score[0] === bestScore[0] && score[1] > bestScore[1])) {
          best = list[i];
          bestScore = score;
        }
      }
      var profile = Object.assign({}, best);
      profile.isGuest = false;
      return {
        wxInfo: profile,
        openid: openid
      };
    });
  },

  mergeGuestProgress: function (profile, guest) {
    var cloudPass = Number(profile.pass);
    var guestPass = Number(guest.pass);
    profile.pass = Math.max(isFinite(cloudPass) && cloudPass > 0 ? Math.floor(cloudPass) : 1,
      isFinite(guestPass) && guestPass > 0 ? Math.floor(guestPass) : 1);
    var cloudCredit = Number(profile.credit);
    var guestCredit = Number(guest.credit);
    profile.credit = Math.max(isFinite(cloudCredit) && cloudCredit >= 0 ? Math.floor(cloudCredit) : 0,
      isFinite(guestCredit) && guestCredit >= 0 ? Math.floor(guestCredit) : 0);
  },

  createGuest: function (openid, profileChecked, cached) {
    var current = wx.getStorageSync("userInfo");
    if (isLoggedInUser(current)) return current;
    var source = current && current.wxInfo && current.wxInfo.isGuest ? current : cached;
    var previous = source && source.wxInfo && source.wxInfo.isGuest ? source.wxInfo : null;
    var previousPass = previous ? Number(previous.pass) : NaN;
    var previousCredit = previous ? Number(previous.credit) : NaN;
    var guest = {
      wxInfo: {
        nickName: (previous && previous.nickName) || "诗友",
        pass: isFinite(previousPass) && previousPass > 0 ? Math.floor(previousPass) : 1,
        credit: isFinite(previousCredit) && previousCredit >= 0 ? Math.floor(previousCredit) : 300,
        isGuest: true
      },
      openid: openid || (source && source.openid) || "",
      profileChecked: !!profileChecked
    };
    wx.setStorageSync("userInfo", guest);
    return guest;
  },

  flushUserSave: function () {
    var user = wx.getStorageSync("userInfo");
    if (!user || !user.wxInfo || user.wxInfo.isGuest || !user.wxInfo._id) return;
    var payload = {
      pass: Number(user.wxInfo.pass) > 0 ? Math.floor(Number(user.wxInfo.pass)) : 1,
      credit: Number(user.wxInfo.credit) >= 0 && isFinite(Number(user.wxInfo.credit)) ?
        Math.floor(Number(user.wxInfo.credit)) : 0,
      nickName: user.wxInfo.nickName || "诗友"
    };
    var key = [user.wxInfo._id, payload.pass, payload.credit, payload.nickName].join("|");
    if (key === this._lastSavedKey) return;
    if (this._saving) {
      if (key !== this._savingKey) this._saveAgain = true;
      return;
    }
    var that = this;
    this._saving = true;
    this._savingKey = key;
    cloud.ready().then(function () {
      return cloud.database().collection("user_info").doc(user.wxInfo._id).update({
        data: payload
      });
    }).then(function () {
      that._lastSavedKey = key;
      that._saving = false;
      if (that._saveAgain) {
        that._saveAgain = false;
        that.flushUserSave();
      }
    }).catch(function (err) {
      console.log("保存用户信息失败", err);
      that._saving = false;
      if (that._saveAgain) {
        that._saveAgain = false;
        that.flushUserSave();
      }
    });
  },

  onHide: function () {
    this.flushUserSave();
  }
});
