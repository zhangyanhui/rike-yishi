// 完善资料页：游客从首页/排行榜按需进入，保存后合并本地闯关进度
var cloud = require("../../utils/cloud.js");

var SAVE_RETRY_DELAYS = [300, 800];
var MAX_NICKNAME_LENGTH = 20;

function trimNickname(value) {
  var trimmed = String(value || "").trim();
  if (typeof Array.from === "function") {
    return Array.from(trimmed).slice(0, MAX_NICKNAME_LENGTH).join("");
  }
  return trimmed.slice(0, MAX_NICKNAME_LENGTH);
}

function runWithRetry(task, attempt) {
  return task().catch(function (err) {
    if (attempt >= SAVE_RETRY_DELAYS.length) throw err;
    console.warn("保存用户信息失败，准备重试", err);
    var wait = SAVE_RETRY_DELAYS[attempt];
    return new Promise(function (resolve) {
      setTimeout(resolve, wait);
    }).then(function () {
      return runWithRetry(task, attempt + 1);
    });
  });
}

function pickBestDoc(list) {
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
  return best;
}

Page({
  data: {
    submitting: false
  },

  onLoad: function () {
    var usrinfo = wx.getStorageSync("userInfo");
    if (usrinfo && usrinfo.wxInfo && !usrinfo.wxInfo.isGuest) {
      this.backToIndex();
    }
  },

  backToIndex: function () {
    var pages = getCurrentPages();
    if (pages.length > 1) {
      wx.navigateBack();
    } else {
      wx.reLaunch({
        url: "/pages/index/index"
      });
    }
  },

  unlockSubmit: function () {
    this._submitting = false;
    this.setData({
      submitting: false
    });
  },

  formsubmit: function (e) {
    if (this._submitting) return;
    var nickName = trimNickname(e.detail.value.nickname);
    if (!nickName) {
      wx.showToast({
        title: "请先填写昵称",
        icon: "none"
      });
      return;
    }
    this._submitting = true;
    this.setData({
      submitting: true
    });
    var localUser = wx.getStorageSync("userInfo") || {};
    var localProfile = localUser.wxInfo || {};
    this.saveProfile(nickName, localProfile, localUser.openid || "");
  },

  onNicknameReview: function (e) {
    var detail = (e && e.detail) || {};
    if (detail.pass === false && !detail.timeout) {
      wx.showToast({
        title: "昵称未通过审核，请重新填写",
        icon: "none"
      });
    } else if (detail.timeout) {
      wx.showToast({
        title: "昵称审核超时，请重试",
        icon: "none"
      });
    }
  },

  ensureOpenid: function (cachedOpenid) {
    return cloud.ready().then(function () {
      var openid = cachedOpenid || wx.getStorageSync("openid");
      if (openid) return openid;
      return cloud.callFunction({
        name: "getOpenidShared",
        data: {}
      }).then(function (res) {
        var oid = res && res.result && res.result.openid;
        if (oid) wx.setStorageSync("openid", oid);
        if (!oid) throw new Error("未获取到openid");
        return oid;
      });
    });
  },

  writeProfile: function (nickName, localProfile, openid) {
    var db = cloud.database();
    return db.collection("user_info").where({
      _openid: openid
    }).limit(20).get().then(function (res) {
      var list = (res && res.data) || [];
      if (list.length > 0) {
        var existing = pickBestDoc(list);
        var localPass = localProfile.isGuest ? (Number(localProfile.pass) || 1) : 1;
        var localCredit = localProfile.isGuest ? (Number(localProfile.credit) || 0) : 0;
        var existingPassNum = Number(existing.pass);
        var existingCreditNum = Number(existing.credit);
        var existingPass = isFinite(existingPassNum) && existingPassNum > 0 ? Math.floor(existingPassNum) : 1;
        var existingCredit = isFinite(existingCreditNum) && existingCreditNum >= 0 ? Math.floor(existingCreditNum) : 0;
        var patch = {
          nickName: nickName,
          pass: Math.max(existingPass, localPass),
          credit: Math.max(existingCredit, localCredit),
          isGuest: false
        };
        return db.collection("user_info").doc(existing._id).update({
          data: patch
        }).then(function () {
          return {
            profile: Object.assign({}, existing, patch),
            openid: openid
          };
        });
      }
      var guestPass = Number(localProfile.pass);
      var guestCredit = Number(localProfile.credit);
      var newProfile = {
        nickName: nickName,
        pass: isFinite(guestPass) && guestPass > 0 ? Math.floor(guestPass) : 1,
        credit: isFinite(guestCredit) && guestCredit >= 0 ? Math.floor(guestCredit) : 300,
        isGuest: false
      };
      return db.collection("user_info").add({
        data: newProfile
      }).then(function (addRes) {
        return {
          profile: Object.assign({
            _id: addRes._id,
            _openid: openid
          }, newProfile),
          openid: openid
        };
      });
    });
  },

  saveProfile: function (nickName, localProfile, openid) {
    var that = this;
    wx.showLoading({
      title: "保存中...",
      mask: true
    });
    runWithRetry(function () {
      return that.ensureOpenid(openid).then(function (resolvedOpenid) {
        openid = resolvedOpenid;
        return that.writeProfile(nickName, localProfile, resolvedOpenid);
      });
    }, 0).then(function (result) {
      that.finishLogin(result.profile, result.openid);
    }).catch(function (err) {
      console.error("保存用户信息失败", err);
      wx.hideLoading();
      that.unlockSubmit();
      wx.showToast({
        title: "保存失败，请重试",
        icon: "none"
      });
    });
  },

  finishLogin: function (profile, openid) {
    wx.hideLoading();
    var t = {
      wxInfo: profile,
      openid: openid
    };
    wx.setStorageSync("userInfo", t);
    wx.setStorageSync("openid", openid);
    wx.showToast({
      title: "保存成功",
      icon: "success",
      duration: 1200
    });
    setTimeout(function () {
      var pages = getCurrentPages();
      var current = pages[pages.length - 1];
      if (!current || current.route !== "pages/login2/login") return;
      if (pages.length > 1) {
        wx.navigateBack();
      } else {
        wx.reLaunch({
          url: "/pages/index/index"
        });
      }
    }, 800);
  },

  onShareAppMessage: function () {
    return {
      title: "我在玩《日课一诗》，每日一首诗，答题闯关，你也来试试！",
      path: "/pages/index/index"
    };
  },

  onShareTimeline: function () {
    return {
      title: "大鹏一日同风起，扶摇直上九万里。",
      path: "/pages/index/index"
    };
  }
});
