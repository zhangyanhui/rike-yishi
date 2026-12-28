var app = getApp();
var quiz = require("../../utils/quiz.js");
var cloud = require("../../utils/cloud.js");
var SKIP_REWARDED_AD_UNIT_ID = "adunit-xxxxxxxxxxxxxxxx";

function toInteger(value, fallback) {
  var num = Number(value);
  return isFinite(num) ? Math.floor(num) : fallback;
}

function toParagraphs(value) {
  var text = value == null ? "" : String(value);
  text = text.replace(/\\r\\n|\\n/g, "\n").replace(/\r\n?/g, "\n").trim();
  if (!text) return [];
  var lines = text.split(/\n+/).map(function(line) {
    return line.trim();
  }).filter(function(line) {
    return !!line;
  });
  var maxLength = 90;
  var paragraphs = [];
  lines.forEach(function(line) {
    var chars = Array.from(line);
    if (chars.length <= maxLength) {
      paragraphs.push(line);
      return;
    }
    var sentences = line.match(/[^。！？!?；;…]+[。！？!?；;…]*[”’」』）)]*/g) || [line];
    var buffer = "";
    sentences.forEach(function(sentence) {
      if (buffer && Array.from(buffer + sentence).length > maxLength) {
        paragraphs.push(buffer);
        buffer = sentence;
      } else {
        buffer += sentence;
      }
    });
    if (!buffer) return;
    var rest = Array.from(buffer);
    while (rest.length > maxLength) {
      paragraphs.push(rest.slice(0, maxLength).join(""));
      rest = rest.slice(maxLength);
    }
    if (rest.length) paragraphs.push(rest.join(""));
  });
  return paragraphs;
}

Page({
  data: {
    userReady: false,
    loading: true,
    loadError: false,
    allPassed: false,
    currlevelnum: 1,
    usergoldcoin: 0,
    subjectType: "",
    gradeName: "",
    textcontent: "",
    imageName: "",
    imageHave: false,
    subjectalignleft: false,
    resuletextDisplay: true,
    resultText: "",
    resultTextShow: [],
    resultTextShowIsabled: [],
    resultSelecttext: [],
    wordlist: [],
    wordShowStatus: [],
    okWindowshow: false,
    wrongWindowshow: false,
    okWindowRewardText: "",
    okWindowEyebrow: "答对了",
    wrongWindowRewardText: "",
    okWindowbtnlist: [1, 1, 1, 1],
    okWindowTabLabels: ["原文", "译文", "鉴赏", "作者"],
    okWindowShowindex: 0,
    okWindowcontenttext: "",
    okWindowtranslateparas: [],
    okWindowappreciationparas: [],
    okWindowauthorparas: [],
    okWindowauthorname: "",
    okWindowauthortime: "",
    okWindowpoetryname: "",
    resultTextnext: ""
  },

  onLoad: function () {
    var that = this;
    // 激励视频广告改为点击「跳过」时再创建（bindSkipTap → initSkipAd），
    // 避免每次进入答题页都创建广告实例，页面退出销毁时开发者工具刷屏
    // removeTextView/removeImageView:fail not found。
    var cached = wx.getStorageSync("userInfo");
    var cachedInfo = cached && cached.wxInfo;
    if (cachedInfo) {
      var cachedLevel = toInteger(cachedInfo.pass, 1);
      var cachedCredit = toInteger(cachedInfo.credit, 0);
      this.setData({
        userReady: true,
        currlevelnum: cachedLevel > 0 ? cachedLevel : 1,
        usergoldcoin: cachedCredit >= 0 ? cachedCredit : 0
      });
      this.getSubjectData();
    }
    app.ensureUser().then(function (userinfo) {
      if (that._unloaded) return;
      var wxInfo = (userinfo && userinfo.wxInfo) || {};
      var nextLevel = toInteger(wxInfo.pass, 1);
      var nextCredit = toInteger(wxInfo.credit, 0);
      nextLevel = nextLevel > 0 ? nextLevel : 1;
      nextCredit = nextCredit >= 0 ? nextCredit : 0;
      if (cachedInfo && (that.data.okWindowshow || that.data.wrongWindowshow)) return;
      var levelChanged = !cachedInfo || nextLevel !== that.data.currlevelnum;
      if (!cachedInfo || levelChanged || nextCredit !== that.data.usergoldcoin) {
        that.setData({
          userReady: true,
          currlevelnum: nextLevel,
          usergoldcoin: nextCredit
        });
      }
      if (levelChanged) that.getSubjectData();
    }).catch(function (err) {
      if (that._unloaded) return;
      console.error("加载用户信息失败", err);
      if (cachedInfo) return;
      that.setData({
        loading: false,
        loadError: true
      });
    });
  },

  onUnload: function () {
    this._unloaded = true;
    this._questionRequestId = (this._questionRequestId || 0) + 1;
    if (this._skipAd && typeof this._skipAd.destroy === "function") {
      try {
        this._skipAd.destroy();
      } catch (err) {
        // 忽略销毁阶段的环境差异（开发者工具下广告实例可能已回收）
      }
      this._skipAd = null;
    }
  },

  onHide: function () {
    if (!this.data.userReady) return;
    var userinfo = wx.getStorageSync("userInfo");
    if (userinfo && userinfo.wxInfo) {
      userinfo.wxInfo.pass = this.data.currlevelnum;
      userinfo.wxInfo.credit = this.data.usergoldcoin;
      wx.setStorageSync("userInfo", userinfo);
      app.flushUserSave();
    }
  },

  onShareAppMessage: function () {
    return {
      title: "我在玩《日课一诗》，快来一起闯关吧！",
      path: "/pages/index/index"
    };
  },

  bindReturnTap: function () {
    if (getCurrentPages().length > 1) {
      wx.navigateBack();
    } else {
      wx.reLaunch({
        url: "/pages/index/index"
      });
    }
  },

  pickRandomLevel: function (total) {
    var bag = wx.getStorageSync("questionBag");
    var valid = Array.isArray(bag) && bag.length > 0;
    if (valid) {
      for (var i = 0; i < bag.length; i++) {
        if (typeof bag[i] !== "number" || bag[i] < 1 || bag[i] > total) {
          valid = false;
          break;
        }
      }
    }
    if (!valid) {
      bag = [];
      for (var level = 1; level <= total; level++) bag.push(level);
    }
    var index = Math.floor(Math.random() * bag.length);
    var picked = bag.splice(index, 1)[0];
    wx.setStorageSync("questionBag", bag);
    return picked;
  },

  getSubjectData: function () {
    var that = this;
    if (this.data.allPassed) return;
    var level = this.data.currlevelnum;
    var total = toInteger(this.data.totalcount, 1129);
    if (level > total) {
      this.setData({
        allPassed: true,
        loading: false,
        loadError: false
      });
      return;
    }
    var questionLevel = this.pickRandomLevel(total);
    var requestId = (this._questionRequestId || 0) + 1;
    this._questionRequestId = requestId;
    this._answered = true;
    this.setData({
      loading: true,
      loadError: false
    });

    cloud.getDatabase().then(function (db) {
      return db.collection("shici_info").where({
        level: questionLevel
      }).limit(1).get();
    }).then(function (res) {
      if (that._unloaded || requestId !== that._questionRequestId) return;
      var doc = res.data && res.data[0];
      var parsed = quiz.buildQuestionData(doc);
      if (!parsed) {
        that.setData({
          loading: false,
          loadError: true
        });
        that._answered = false;
        return;
      }
      that._shiciInfo = parsed.study;
      var viewData = parsed.data;
      viewData.gradeName = quiz.getGradeName(level);
      viewData.loading = false;
      viewData.loadError = false;
      that.setData(viewData);
      that._answered = !!(that.data.okWindowshow || that.data.wrongWindowshow);
    }).catch(function (err) {
      if (that._unloaded || requestId !== that._questionRequestId) return;
      console.error("加载题目失败", err);
      that.setData({
        loading: false,
        loadError: true
      });
      that._answered = false;
    });
  },

  setWinPopValue: function () {
    var study = this._shiciInfo || {};
    var item = study.item || {};
    var poem = (study.shiciContent || "").replace(/。/g, "。\n");
    var translate = toParagraphs(study.translate);
    var appreciation = toParagraphs(study.appreciation);
    var author = toParagraphs(study.author);
    var btnlist = [
      poem ? 1 : 0,
      translate.length ? 1 : 0,
      appreciation.length ? 1 : 0,
      author.length ? 1 : 0
    ];
    var defaultIndex = 0;
    for (var i = 0; i < btnlist.length; i++) {
      if (btnlist[i]) {
        defaultIndex = i;
        break;
      }
    }
    var rawAnswer = item.resulttext == null ? "" : String(item.resulttext);
    this.setData({
      okWindowShowindex: defaultIndex,
      okWindowcontenttext: poem,
      okWindowtranslateparas: translate,
      okWindowappreciationparas: appreciation,
      okWindowauthorparas: author,
      okWindowbtnlist: btnlist,
      okWindowauthorname: item.shiciAuthor || "",
      okWindowauthortime: item.chaodai || "",
      okWindowpoetryname: item.shiciName || "",
      resultTextnext: rawAnswer.replace("#", "\n")
    });
  },

  passRecord: function () {
    var nextPass = toInteger(this.data.currlevelnum, 1) + 1;
    var userinfo = wx.getStorageSync("userInfo");
    if (userinfo && userinfo.wxInfo) {
      userinfo.wxInfo.pass = nextPass;
      wx.setStorageSync("userInfo", userinfo);
    }
    this.setData({
      currlevelnum: nextPass
    });
    return nextPass;
  },

  finishLevel: function (rewardText, eyebrow) {
    var completedLevel = toInteger(this.data.currlevelnum, 1);
    var chest = 0;
    if (completedLevel % 10 === 0) chest += 50;
    if (completedLevel % 50 === 0) chest += 200;
    if (chest > 0) {
      this.credit_add(chest);
      rewardText = rewardText ? rewardText + " · 关卡宝箱 +" + chest : "关卡宝箱：+" + chest;
    }
    this.setWinPopValue();
    var nextPass = this.passRecord();
    var total = toInteger(this.data.totalcount, 1129);
    this._pendingUpgrade = quiz.getUpgradeGradeName(nextPass);
    this._pendingAllPass = nextPass > total;
    this.setData({
      okWindowshow: true,
      wrongWindowshow: false,
      okWindowRewardText: rewardText || "",
      okWindowEyebrow: eyebrow || "答对了"
    });
    if (this._pendingAllPass) {
      this.setData({
        allPassed: true,
        loading: false,
        loadError: false
      });
    } else {
      this.getSubjectData();
    }
  },

  completeWithReward: function (rewardText, creditAdd) {
    if (this._answered) return;
    this._answered = true;
    if (creditAdd) this.credit_add(creditAdd);
    this.finishLevel(rewardText);
  },

  getLevelWrongCount: function () {
    return this._wrongLevel === this.data.currlevelnum ? (this._wrongCount || 0) : 0;
  },

  recordWrong: function () {
    var level = this.data.currlevelnum;
    if (this._wrongLevel === level) {
      this._wrongCount = (this._wrongCount || 0) + 1;
    } else {
      this._wrongLevel = level;
      this._wrongCount = 1;
    }
  },

  handleWrong: function () {
    if (this._answered) return;
    this._answered = true;
    this.recordWrong();
    var deducted = this.credit_sub(5);
    this.setWinPopValue();
    this.setData({
      okWindowshow: false,
      wrongWindowshow: true,
      wrongWindowRewardText: deducted > 0 ? "金币扣减：-" + deducted : "金币不足，未扣金币"
    });
    this.getSubjectData();
  },

  awardCorrect: function () {
    var wrongCount = this.getLevelWrongCount();
    if (wrongCount === 0) {
      this.completeWithReward("金币奖励：+15（完美首答）", 15);
    } else {
      this.completeWithReward("金币奖励：+10", 10);
    }
  },

  checkResult: function () {
    if (this._answered || !this.data.resuletextDisplay) return;
    var show = this.data.resultTextShow || [];
    var joined = "";
    for (var i = 0; i < show.length; i++) {
      if (show[i] === "") return;
      joined += show[i];
    }
    if (joined === this.data.resultText) {
      this.awardCorrect();
    } else {
      this.handleWrong();
    }
  },

  submitChoice: function (choice) {
    if (this._answered || this.data.loading) return;
    if (String(choice) === String(this.data.resultText)) {
      this.awardCorrect();
    } else {
      this.handleWrong();
    }
  },

  initSkipAd: function () {
    if (this._skipAd || !wx.createRewardedVideoAd) return this._skipAd || null;
    var that = this;
    var ad;
    try {
      ad = wx.createRewardedVideoAd({
        adUnitId: SKIP_REWARDED_AD_UNIT_ID
      });
    } catch (err) {
      console.log("创建激励视频广告失败", err);
      return null;
    }
    ad.onError(function (err) {
      console.log("激励视频广告加载失败", err);
    });
    ad.onClose(function (res) {
      var completed = !res || res.isEnded !== false;
      var shouldSkip = !!that._adPendingSkip;
      that._adPendingSkip = false;
      that._adShowing = false;
      if (!shouldSkip) return;
      if (completed) {
        that.performSkip();
      } else {
        wx.showToast({
          title: "需完整观看广告才能跳过",
          icon: "none"
        });
      }
    });
    this._skipAd = ad;
    return ad;
  },

  performSkip: function () {
    if (this.data.loading || this._answered || this.data.allPassed) return;
    this._answered = true;
    this.finishLevel("已观看激励广告，跳过本题", "已跳过");
  },

  bindSkipTap: function () {
    if (this.data.loading || this._answered || this.data.allPassed || this._adShowing) return;
    var ad = this.initSkipAd();
    if (!ad) {
      wx.showToast({
        title: "当前环境暂不支持激励视频，无法跳过",
        icon: "none"
      });
      return;
    }
    var that = this;
    this._adPendingSkip = true;
    this._adShowing = true;
    ad.show().catch(function () {
      return ad.load().then(function () {
        return ad.show();
      });
    }).catch(function (err) {
      console.log("激励视频广告显示失败", err);
      that._adPendingSkip = false;
      that._adShowing = false;
      wx.showToast({
        title: "广告加载失败，请稍后重试",
        icon: "none"
      });
    });
  },

  bindHelpAnswerTap: function () {
    if (this.data.loading || this._answered || this.data.allPassed) return;
    if (toInteger(this.data.usergoldcoin, 0) < 30) {
      wx.showToast({
        title: "金币不足，求助需要30金币",
        icon: "none",
        duration: 3000
      });
      return;
    }
    if (!this._shiciInfo) return;

    if (!this.data.resuletextDisplay) {
      this._answered = true;
      this.credit_sub(30);
      this.finishLevel("求助消耗：-30", "求助完成");
      return;
    }

    var show = (this.data.resultTextShow || []).slice();
    var disabled = (this.data.resultTextShowIsabled || []).slice();
    var status = (this.data.wordShowStatus || []).slice();
    var words = this.data.wordlist || [];
    var target = String(this.data.resultText || "");
    var used = {};
    var plan = [];
    for (var i = 0; i < show.length; i++) {
      if (disabled[i] === 1 && show[i] === "") {
        var tileIndex = -1;
        for (var j = 0; j < words.length; j++) {
          if (!used[j] && status[j] === 1 && words[j] === target.charAt(i)) {
            tileIndex = j;
            break;
          }
        }
        if (tileIndex === -1) {
          wx.showToast({
            title: "当前题目无法使用求助",
            icon: "none"
          });
          return;
        }
        used[tileIndex] = true;
        plan.push({ slot: i, tile: tileIndex });
      }
    }
    if (!plan.length) {
      wx.showToast({
        title: "当前题目无需使用求助",
        icon: "none"
      });
      return;
    }
    this._answered = true;
    this.credit_sub(30);
    for (var k = 0; k < plan.length; k++) {
      var step = plan[k];
      show[step.slot] = target.charAt(step.slot);
      status[step.tile] = 0;
    }
    this.setData({
      resultTextShow: show,
      wordShowStatus: status
    });
    this.finishLevel("求助消耗：-30", "求助完成");
  },

  bindRefreshTap: function () {
    if (this.data.loading || this._answered || this.data.allPassed) return;
    this.getSubjectData();
  },

  bindWordTap: function (event) {
    if (this.data.loading || this._answered || this.data.allPassed) return;
    var index = parseInt(String((event.currentTarget || event.target).id || "").replace("wordbutton_", ""), 10);
    var words = this.data.wordlist || [];
    var status = (this.data.wordShowStatus || []).slice();
    if (isNaN(index) || index < 0 || index >= words.length || status[index] !== 1) return;
    var show = (this.data.resultTextShow || []).slice();
    var disabled = (this.data.resultTextShowIsabled || []).slice();
    var filled = false;
    for (var i = 0; i < show.length; i++) {
      if (disabled[i] === 1 && show[i] === "") {
        show[i] = words[index];
        filled = true;
        break;
      }
    }
    if (!filled) return;
    status[index] = 0;
    this.setData({
      wordShowStatus: status,
      resultTextShow: show
    });
    this.checkResult();
  },

  bindResultTap: function (event) {
    if (this.data.loading || this._answered || this.data.allPassed) return;
    var index = parseInt(String((event.currentTarget || event.target).id || "").replace("resultbutton_", ""), 10);
    var show = (this.data.resultTextShow || []).slice();
    var disabled = (this.data.resultTextShowIsabled || []).slice();
    if (isNaN(index) || index < 0 || index >= show.length) return;
    if (disabled[index] !== 1 || show[index] === "") return;
    var value = show[index];
    show[index] = "";
    var status = (this.data.wordShowStatus || []).slice();
    var words = this.data.wordlist || [];
    for (var i = 0; i < words.length; i++) {
      if (words[i] === value && status[i] === 0) {
        status[i] = 1;
        break;
      }
    }
    this.setData({
      resultTextShow: show,
      wordShowStatus: status
    });
  },

  bindSelectTap: function (event) {
    if (this.data.loading || this._answered || this.data.allPassed) return;
    var index = parseInt(String((event.currentTarget || event.target).id || "").replace("swordbutton_", ""), 10);
    var choices = this.data.resultSelecttext || [];
    if (isNaN(index) || index < 0 || index >= choices.length) return;
    this.submitChoice(choices[index]);
  },

  bindokWindowbtn: function (event) {
    var index = parseInt(String((event.currentTarget || event.target).id || ""), 10);
    if (isNaN(index) || index < 0 || index >= this.data.okWindowbtnlist.length) return;
    this.setData({
      okWindowShowindex: index
    });
  },

  bindokWindowNextbtn: function () {
    this.setData({
      okWindowshow: false,
      wrongWindowshow: false
    });
    this._answered = false;
    if (this._pendingAllPass) {
      this._pendingAllPass = false;
      this._pendingUpgrade = "";
      wx.showModal({
        title: "恭喜通关",
        content: "恭喜你，已经通过了所有关卡！",
        showCancel: false,
        confirmText: "OK"
      });
      return;
    }
    var grade = this._pendingUpgrade;
    this._pendingUpgrade = "";
    if (grade) {
      wx.showModal({
        title: "恭喜晋级",
        content: "恭喜你晋级为：" + grade,
        showCancel: false,
        confirmText: "确定"
      });
    }
  },

  credit_add: function (amount) {
    var user = wx.getStorageSync("userInfo");
    if (!user || !user.wxInfo) return;
    var current = toInteger(user.wxInfo.credit, 0);
    if (current < 0) current = 0;
    user.wxInfo.credit = current + amount;
    wx.setStorageSync("userInfo", user);
    this.setData({
      usergoldcoin: user.wxInfo.credit
    });
  },

  credit_sub: function (amount) {
    var user = wx.getStorageSync("userInfo");
    if (!user || !user.wxInfo) return 0;
    var current = toInteger(user.wxInfo.credit, 0);
    if (current < 0) current = 0;
    var deducted = Math.min(current, amount);
    user.wxInfo.credit = current - deducted;
    wx.setStorageSync("userInfo", user);
    this.setData({
      usergoldcoin: user.wxInfo.credit
    });
    return deducted;
  }
});
