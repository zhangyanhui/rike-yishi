var app = getApp();
var cloud = require("../../utils/cloud.js");

function getInitial(name) {
  var text = (name || "").trim();
  if (!text) return "诗";
  var chars = Array.from(text);
  return chars[0] || "诗";
}

function toCount(value) {
  var num = Number(value);
  return isFinite(num) && num > 0 ? Math.floor(num) : 0;
}

function decorateUser(profile) {
  var user = Object.assign({}, profile || {});
  var pass = Number(user.pass);
  var credit = Number(user.credit);
  var nickName = String(user.nickName || "").trim();
  user.nickName = nickName || "诗友";
  user.pass = isFinite(pass) && pass > 0 ? Math.floor(pass) : 1;
  user.credit = isFinite(credit) && credit >= 0 ? Math.floor(credit) : 0;
  user.initial = getInitial(user.nickName);
  user.battleWins = toCount(user.battleWins);
  user.battleLosses = toCount(user.battleLosses);
  user.battleDraws = toCount(user.battleDraws);
  user.battleTotal = toCount(user.battleTotal);
  user.battleStreak = toCount(user.battleStreak);
  user.battleBestStreak = toCount(user.battleBestStreak);
  user.battleSub = (user.battleStreak > 0 ? "当前 " + user.battleStreak + " 连胜 · " : "") +
    "总胜 " + user.battleWins + " 局";
  return user;
}

function sortPassList(list) {
  return list.slice().sort(function (a, b) {
    if (b.pass !== a.pass) {
      return b.pass - a.pass;
    }
    return b.credit - a.credit;
  });
}

function withPassRank(list) {
  var prev = null;
  return list.map(function (item, index) {
    var rank = prev && prev.pass === item.pass
      ? prev.displayRank
      : index + 1;
    var decorated = Object.assign({}, item, { displayRank: rank });
    prev = decorated;
    return decorated;
  });
}

function sortBattleList(list) {
  return list.slice().sort(function (a, b) {
    if (b.battleBestStreak !== a.battleBestStreak) {
      return b.battleBestStreak - a.battleBestStreak;
    }
    return b.battleWins - a.battleWins;
  });
}

function withDisplayRank(list) {
  var prev = null;
  return list.map(function (item, index) {
    var rank = prev && prev.battleBestStreak === item.battleBestStreak
      ? prev.displayRank
      : index + 1;
    var decorated = Object.assign({}, item, { displayRank: rank });
    prev = decorated;
    return decorated;
  });
}

function buildBattleSummary(user) {
  if (user.battleBestStreak > 0) {
    return "最高连胜 " + user.battleBestStreak + " 局 · 总胜 " + user.battleWins + " 局";
  }
  return user.battleTotal > 0 ? "赢一局即可上榜" : "完成对战即可上榜";
}

Page({
  data: {
    activeTab: "pass",
    mylevel: 0,
    loading: true,
    loadError: false,
    rank_friend: [],
    battleRank: [],
    myBattleLevel: 0,
    myBattle: {
      streak: 0,
      bestStreak: 0,
      wins: 0,
      total: 0
    },
    myBattleSummary: "完成对战即可上榜",
    user: {
      nickName: "诗友",
      initial: "诗",
      pass: 1,
      credit: 0
    }
  },

  onShow: function () {
    this.loadRankData();
  },

  switchTab: function (event) {
    var tab = event && event.currentTarget && event.currentTarget.dataset
      ? event.currentTarget.dataset.tab
      : "";
    if (tab !== "pass" && tab !== "battle") return;
    if (tab === this.data.activeTab) return;
    this.setData({
      activeTab: tab
    });
  },

  goBattle: function () {
    wx.navigateTo({
      url: "/pages/battle/battle"
    });
  },

  loadRankData: function () {
    var that = this;
    var requestId = (this._loadRequestId || 0) + 1;
    this._loadRequestId = requestId;
    this.setData({
      loading: !this._hasLoaded,
      loadError: false
    });

    app.ensureUser().then(function (userWrapper) {
      if (requestId !== that._loadRequestId) return;
      var wxInfo = userWrapper && userWrapper.wxInfo;
      if (!wxInfo || wxInfo.isGuest) {
        that.setData({
          loading: false,
          loadError: false,
          rank_friend: [],
          battleRank: [],
          mylevel: 0,
          myBattleLevel: 0
        });
        that.promptLogin();
        return;
      }

      var currentUser = decorateUser(wxInfo);
      that.setData({
        user: currentUser
      });
      var db = cloud.database();
      var _ = db.command;
      var myDocPromise = currentUser._id
        ? db.collection("user_info").doc(currentUser._id).get().then(function (res) {
            return res && res.data ? decorateUser(res.data) : null;
          }).catch(function () {
            return null;
          })
        : Promise.resolve(null);

      Promise.all([
        db.collection("user_info").orderBy("pass", "desc").orderBy("credit", "desc").limit(20).get(),
        db.collection("user_info").where({
          battleBestStreak: _.gt(0)
        }).orderBy("battleBestStreak", "desc").limit(20).get(),
        myDocPromise
      ]).then(function (results) {
        if (requestId !== that._loadRequestId) return;
        var rawByPass = (results[0] && results[0].data) || [];
        var rawBattle = (results[1] && results[1].data) || [];
        var freshUser = results[2] ? decorateUser(results[2]) : currentUser;
        if (freshUser._id && freshUser._id === currentUser._id) {
          freshUser.pass = Math.max(freshUser.pass, currentUser.pass);
          var cached = wx.getStorageSync("userInfo");
          if (cached && cached.wxInfo && cached.wxInfo._id === freshUser._id &&
              cached.wxInfo.pass !== freshUser.pass) {
            cached.wxInfo.pass = freshUser.pass;
            wx.setStorageSync("userInfo", cached);
          }
        }
        var rankPass = freshUser.pass;
        return db.collection("user_info").where({
          pass: _.gt(rankPass)
        }).count().then(function (rankRes) {
          if (requestId !== that._loadRequestId) return;
          var higherPass = (rankRes && rankRes.total) || 0;
          var passList = withPassRank(sortPassList(rawByPass.map(decorateUser)).slice(0, 10));
          var battleList = withDisplayRank(
            sortBattleList(rawBattle.map(decorateUser)).slice(0, 10)
          );
          var patch = {
            rank_friend: passList,
            mylevel: higherPass + 1,
            battleRank: battleList,
            myBattle: {
              streak: freshUser.battleStreak,
              bestStreak: freshUser.battleBestStreak,
              wins: freshUser.battleWins,
              total: freshUser.battleTotal
            },
            myBattleSummary: buildBattleSummary(freshUser),
            user: freshUser,
            myBattleLevel: 0,
            loading: false,
            loadError: false
          };
          that._hasLoaded = true;
          if (freshUser.battleBestStreak <= 0) {
            that.setData(patch);
            return;
          }
          return db.collection("user_info").where({
            battleBestStreak: _.gt(freshUser.battleBestStreak)
          }).count().then(function (rankRes) {
            if (requestId !== that._loadRequestId) return;
            patch.myBattleLevel = ((rankRes && rankRes.total) || 0) + 1;
            that.setData(patch);
          }).catch(function (err) {
            if (requestId !== that._loadRequestId) return;
            console.error("加载对战排名失败", err);
            for (var i = 0; i < battleList.length; i++) {
              if (battleList[i]._id && battleList[i]._id === freshUser._id) {
                patch.myBattleLevel = battleList[i].displayRank;
                break;
              }
            }
            that.setData(patch);
          });
        });
      }).catch(function (err) {
        if (requestId !== that._loadRequestId) return;
        console.error("加载排行榜失败", err);
        that.setData({
          loading: false,
          loadError: true
        });
      });
    }).catch(function (err) {
      if (requestId !== that._loadRequestId) return;
      console.error("加载用户信息失败", err);
      that.setData({
        loading: false,
        loadError: true
      });
    });
  },

  promptLogin: function () {
    if (this._loginPromptShowing) return;
    this._loginPromptShowing = true;
    var that = this;
    wx.showModal({
      title: "登录后上榜",
      content: "设置昵称，保存你的闯关进度并查看排名",
      confirmText: "去登录",
      cancelText: "继续闯关",
      success: function (res) {
        if (res.confirm) {
          wx.navigateTo({
            url: "../login2/login"
          });
        } else if (getCurrentPages().length > 1) {
          wx.navigateBack({});
        } else {
          wx.reLaunch({
            url: "/pages/index/index"
          });
        }
      },
      complete: function () {
        that._loginPromptShowing = false;
      }
    });
  },

  onShareAppMessage: function () {
    if (this.data.activeTab === "battle") {
      var best = (this.data.myBattle && this.data.myBattle.bestStreak) || 0;
      return {
        title: best > 0
          ? "我在诗词对战中最高连胜 " + best + " 局，敢来挑战吗？"
          : "诗词对战：60 秒看谁答对更多，快来挑战我！",
        path: "/pages/index/index"
      };
    }
    var pass = (this.data.user && this.data.user.pass) || 1;
    return {
      title: "我在《日课一诗》中已闯过 " + pass + " 关，你敢来挑战吗？",
      path: "/pages/index/index"
    };
  }
});
