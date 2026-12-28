var app = getApp();
var quiz = require("../../utils/quiz.js");
var cloud = require("../../utils/cloud.js");

var DURATION_SEC = 60;
var POLL_INTERVAL = 800;
var RESULT_WAIT_MS = 20000;

function getInitial(name) {
  var text = String(name || "").trim();
  if (!text) return "诗";
  var chars = Array.from(text);
  return chars[0] || "诗";
}

function toInteger(value, fallback) {
  var num = Number(value);
  return isFinite(num) ? Math.floor(num) : fallback;
}

function formatSeconds(ms) {
  var value = Number(ms);
  if (!isFinite(value) || value < 0) value = 0;
  return (value / 1000).toFixed(1);
}

function createSeededRandom(seedText) {
  var seed = 9301;
  var text = String(seedText || "poem");
  for (var i = 0; i < text.length; i++) {
    seed = (seed * 31 + text.charCodeAt(i)) % 2147483647;
  }
  if (seed <= 0) seed = 12345;
  return function () {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
}

Page({
  data: {
    pageState: "loading",
    errorText: "",
    roomId: "",
    roomCode: "",
    joinCode: "",
    joinError: "",
    joining: false,
    durationSec: DURATION_SEC,
    myName: "诗友",
    myInitial: "诗",
    opponentName: "",
    opponentInitial: "",
    isCreator: false,
    timeLeft: DURATION_SEC,
    timePercent: 100,
    correctCount: 0,
    questionNo: 0,
    totalQuestions: 0,
    subjectType: "",
    questionText: "",
    questionImage: "",
    questionImageHave: false,
    subjectalignleft: false,
    resuletextDisplay: true,
    resultTextShow: [],
    resultTextShowIsabled: [],
    resultSelecttext: [],
    wordlist: [],
    wordShowStatus: [],
    feedbackText: "",
    feedbackType: "",
    myCorrect: 0,
    myElapsedText: "0.0",
    opponentCorrect: 0,
    opponentElapsedText: "--",
    opponentFinished: false,
    resultTitle: "",
    resultSubtitle: "",
    resultType: "draw"
  },

  onLoad: function (options) {
    var that = this;
    this._unloaded = false;
    this._myProfile = { nickName: "诗友", initial: "诗" };
    this.resetBattleState();
    this._durationMs = DURATION_SEC * 1000;

    var sharedRoomId = options && options.roomId ? String(options.roomId).trim() : "";
    if (sharedRoomId) {
      try {
        sharedRoomId = decodeURIComponent(sharedRoomId);
      } catch (err) {}
    }

    app.ensureUser().then(function (userinfo) {
      if (that._unloaded) return;
      var wxInfo = (userinfo && userinfo.wxInfo) || {};
      var name = String(wxInfo.nickName || "").trim() || "诗友";
      var initial = getInitial(name);
      that._myProfile = {
        nickName: name.slice(0, 12),
        initial: initial
      };
      that.setData({
        myName: that._myProfile.nickName,
        myInitial: initial
      });
      if (sharedRoomId) {
        return that.joinRoom(sharedRoomId);
      }
      return that.createRoom();
    }).catch(function (err) {
      if (that._unloaded) return;
      console.error("准备对战失败", err);
      that.showError("对战加载失败，请检查网络后重试");
    });
  },

  onShow: function () {
    if (this.data.pageState === "playing") {
      this.tickBattle();
    }
  },

  onUnload: function () {
    this._unloaded = true;
    this.stopPolling();
    this.stopBattleTimer();
  },

  onShareAppMessage: function () {
    var roomId = this.data.roomId || this._roomId;
    if (roomId && this.data.pageState === "lobby") {
      return {
        title: (this.data.myName || "诗友") + "邀你诗词对战，" + this.data.durationSec + "秒看谁答对更多！",
        path: "/pages/battle/battle?roomId=" + encodeURIComponent(roomId)
      };
    }
    return {
      title: "诗词对战：" + DURATION_SEC + "秒看谁答对更多，快来挑战我！",
      path: "/pages/battle/battle"
    };
  },

  callBattle: function (action, payload) {
    var data = Object.assign({ action: action }, payload || {});
    return cloud.callFunction({
      name: "battle",
      data: data
    }).then(function (res) {
      var result = (res && res.result) || {};
      if (!result.ok) {
        var err = new Error(result.message || "对战服务异常，请稍后重试");
        err.code = result.code || "";
        err.battleError = true;
        throw err;
      }
      return result.room;
    });
  },

  resetBattleState: function () {
    this.stopPolling();
    this.stopBattleTimer();
    this._pollTimer = null;
    this._battleTimer = null;
    this._feedbackTimer = null;
    this._roomId = "";
    this._pollDeadline = 0;
    this._started = false;
    this._finished = false;
    this._submitting = false;
    this._locked = true;
    this._questions = [];
    this._currentIndex = 0;
    this._currentQuestion = null;
    this._answers = [];
    this._correctCount = 0;
    this._lastCorrectElapsedMs = 0;
    this._finalElapsedMs = 0;
    this._battleStartAt = 0;
    this._joining = false;
  },

  createRoom: function () {
    var that = this;
    this.resetBattleState();
    this.setData({
      pageState: "loading",
      errorText: "",
      roomId: "",
      roomCode: "",
      joinError: "",
      feedbackText: "",
      feedbackType: ""
    });
    var profile = this._myProfile || { nickName: "诗友", initial: "诗" };
    return this.callBattle("create", {
      nickName: profile.nickName,
      initial: profile.initial
    }).then(function (room) {
      if (that._unloaded) return;
      that.applyRoom(room);
    }).catch(function (err) {
      if (that._unloaded) return;
      console.error("发起对战失败", err);
      that.showError(err && err.battleError ? err.message : "发起对战失败，请检查网络后重试");
    });
  },

  joinRoom: function (roomId) {
    var that = this;
    if (!roomId) {
      this.showError("房间号无效");
      return Promise.resolve();
    }
    this.setData({
      pageState: "loading",
      errorText: ""
    });
    var profile = this._myProfile || { nickName: "诗友", initial: "诗" };
    return this.callBattle("join", {
      roomId: roomId,
      nickName: profile.nickName,
      initial: profile.initial
    }).then(function (room) {
      if (that._unloaded) return;
      that.applyRoom(room);
    }).catch(function (err) {
      if (that._unloaded) return;
      console.error("加入对战失败", err);
      that.showError(err && err.battleError ? err.message : "加入对战失败，请检查网络后重试");
    });
  },

  bindJoinCodeInput: function (event) {
    var raw = event && event.detail ? event.detail.value : "";
    var value = String(raw || "").toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 6);
    this.setData({
      joinCode: value,
      joinError: ""
    });
    return value;
  },

  tapJoinByCode: function () {
    var that = this;
    if (this._joining) return;
    var code = String(this.data.joinCode || "").trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) {
      this.setData({ joinError: "请输入 6 位房间号" });
      return;
    }
    this._joining = true;
    this.stopPolling();
    this.setData({
      joining: true,
      joinError: ""
    });
    var profile = this._myProfile || { nickName: "诗友", initial: "诗" };
    return this.callBattle("join", {
      roomCode: code,
      nickName: profile.nickName,
      initial: profile.initial
    }).then(function (room) {
      that._joining = false;
      that.setData({ joining: false });
      if (that._unloaded) return;
      that.applyRoom(room);
    }).catch(function (err) {
      that._joining = false;
      if (that._unloaded) return;
      var message = err && err.battleError ? err.message : "加入失败，请检查网络后重试";
      that.setData({
        joining: false,
        joinError: message
      });
      if (that.data.pageState === "lobby" && that._roomId) {
        that.startPolling();
      }
    });
  },

  copyRoomCode: function () {
    var code = this.data.roomCode;
    if (!code) return;
    wx.setClipboardData({ data: code });
  },

  showError: function (text) {
    this.stopPolling();
    this.stopBattleTimer();
    this._locked = true;
    this.setData({
      pageState: "error",
      errorText: text || "对战服务异常，请稍后重试"
    });
  },

  applyRoom: function (room) {
    if (!room) {
      this.showError("房间数据异常，请稍后重试");
      return;
    }
    this._roomId = room.roomId || this._roomId;
    var durationSec = Math.max(5, toInteger(room.durationSec, DURATION_SEC));
    var me = room.me || {};
    var opp = room.opponent || {};
    this.setData({
      roomId: this._roomId,
      roomCode: room.roomCode || "",
      durationSec: durationSec,
      isCreator: !!room.isCreator,
      myName: me.nickName || this.data.myName,
      myInitial: me.initial || this.data.myInitial,
      opponentName: opp.nickName || "",
      opponentInitial: opp.initial || ""
    });

    if (room.status === "waiting") {
      if (this.data.pageState !== "lobby") {
        this.setData({ pageState: "lobby" });
      }
      this.startPolling();
      return;
    }
    if (room.status === "playing") {
      if (room.myResult) {
        if (this.data.pageState !== "waitingResult") {
          this.applyWaitingResult(room);
        }
        return;
      }
      if (!this._started) {
        this.startBattle(room);
      }
      return;
    }
    if (room.status === "finished") {
      this.stopPolling();
      this.stopBattleTimer();
      this.showResult(room);
      return;
    }
    this.showError("房间状态异常，请返回重试");
  },

  startPolling: function () {
    var that = this;
    if (this._pollTimer || this._unloaded) return;
    this._pollTimer = setInterval(function () {
      that.pollRoom();
    }, POLL_INTERVAL);
    this.pollRoom();
  },

  stopPolling: function () {
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
    this._pollInFlight = false;
  },

  pollRoom: function () {
    var that = this;
    var roomId = this._roomId;
    if (!roomId || this._unloaded || this._pollInFlight) return;
    if (this.data.pageState === "waitingResult" && this._pollDeadline &&
        Date.now() > this._pollDeadline) {
      this.handleResultTimeout();
      return;
    }
    this._pollInFlight = true;
    this.callBattle("poll", { roomId: roomId }).then(function (room) {
      that._pollInFlight = false;
      if (that._unloaded || roomId !== that._roomId) return;
      var state = that.data.pageState;
      if (state === "waitingResult") {
        that.applyResultRoom(room);
      } else if (state === "lobby" || state === "loading") {
        that.applyRoom(room);
      }
    }).catch(function (err) {
      that._pollInFlight = false;
      if (that._unloaded || roomId !== that._roomId) return;
      if (err && (err.code === "ROOM_NOT_FOUND" || err.code === "NOT_IN_ROOM")) {
        that.showError(err.message || "房间已失效");
      }
    });
  },

  startBattle: function (room) {
    if (this._started) return;
    this.stopPolling();
    var raws = room.questions || [];
    var mapped = [];
    for (var i = 0; i < raws.length; i++) {
      var raw = raws[i] || {};
      if (!raw.item) continue;
      var parsed = quiz.buildQuestionData({
        shicilist: [raw.item],
        wordlist: raw.wordlist
      }, createSeededRandom(String(raw.qid || ("q" + i))));
      if (!parsed) continue;
      mapped.push({
        qid: String(raw.qid || ""),
        viewData: parsed.data
      });
    }
    if (!mapped.length) {
      this.showError("题目加载失败，请返回重试");
      return;
    }

    this._started = true;
    this._finished = false;
    this._submitting = false;
    this._locked = true;
    this._questions = mapped;
    this._currentIndex = 0;
    this._currentQuestion = null;
    this._answers = [];
    this._correctCount = 0;
    this._lastCorrectElapsedMs = 0;
    this._finalElapsedMs = 0;
    this._durationMs = Math.max(5, toInteger(room.durationSec, DURATION_SEC)) * 1000;

    var opp = room.opponent || {};
    this.setData({
      pageState: "playing",
      durationSec: Math.round(this._durationMs / 1000),
      timeLeft: Math.ceil(this._durationMs / 1000),
      timePercent: 100,
      correctCount: 0,
      questionNo: 1,
      totalQuestions: mapped.length,
      feedbackText: "",
      feedbackType: "",
      opponentName: opp.nickName || this.data.opponentName,
      opponentInitial: opp.initial || this.data.opponentInitial
    });
    this.showQuestion(0);
    this._battleStartAt = Date.now();
    this.startBattleTimer();
  },

  stopBattleTimer: function () {
    if (this._battleTimer) {
      clearInterval(this._battleTimer);
      this._battleTimer = null;
    }
    if (this._feedbackTimer) {
      clearTimeout(this._feedbackTimer);
      this._feedbackTimer = null;
    }
  },

  startBattleTimer: function () {
    var that = this;
    this.stopBattleTimer();
    this._battleTimer = setInterval(function () {
      that.tickBattle();
    }, 200);
  },

  tickBattle: function () {
    if (this._unloaded || this._finished || this.data.pageState !== "playing") return;
    var elapsed = Date.now() - this._battleStartAt;
    if (elapsed >= this._durationMs) {
      this.finishBattle();
      return;
    }
    var remaining = this._durationMs - elapsed;
    var sec = Math.ceil(remaining / 1000);
    if (sec !== this.data.timeLeft) {
      var percent = Math.max(0, Math.min(100, (remaining / this._durationMs) * 100));
      this.setData({
        timeLeft: sec,
        timePercent: Math.round(percent * 10) / 10
      });
    }
  },

  canAnswer: function () {
    return !this._unloaded && this.data.pageState === "playing" &&
      !this._locked && !this._finished && !!this._currentQuestion;
  },

  showQuestion: function (index) {
    var question = this._questions[index];
    if (!question) return;
    this._currentIndex = index;
    this._currentQuestion = question;
    this._locked = false;
    var data = question.viewData || {};
    this.setData({
      questionNo: index + 1,
      subjectType: data.subjectType || "",
      questionText: data.textcontent || "",
      questionImage: data.imageName || "",
      questionImageHave: !!data.imageHave,
      subjectalignleft: !!data.subjectalignleft,
      resuletextDisplay: !!data.resuletextDisplay,
      resultTextShow: (data.resultTextShow || []).slice(),
      resultTextShowIsabled: (data.resultTextShowIsabled || []).slice(),
      resultSelecttext: (data.resultSelecttext || []).slice(),
      wordlist: (data.wordlist || []).slice(),
      wordShowStatus: (data.wordShowStatus || []).slice(),
      feedbackText: "",
      feedbackType: ""
    });
  },

  bindWordTap: function (event) {
    if (!this.canAnswer()) return;
    var index = parseInt(event.currentTarget && event.currentTarget.dataset ? event.currentTarget.dataset.index : NaN, 10);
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
    this.checkWordComplete();
  },

  bindResultTap: function (event) {
    if (!this.canAnswer()) return;
    var index = parseInt(event.currentTarget && event.currentTarget.dataset ? event.currentTarget.dataset.index : NaN, 10);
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

  checkWordComplete: function () {
    if (!this._currentQuestion) return;
    var show = this.data.resultTextShow || [];
    var joined = "";
    for (var i = 0; i < show.length; i++) {
      if (show[i] === "") return;
      joined += show[i];
    }
    this.submitCurrentAnswer(joined);
  },

  bindSelectTap: function (event) {
    if (!this.canAnswer()) return;
    var index = parseInt(event.currentTarget && event.currentTarget.dataset ? event.currentTarget.dataset.index : NaN, 10);
    var choices = this.data.resultSelecttext || [];
    if (isNaN(index) || index < 0 || index >= choices.length) return;
    this.submitCurrentAnswer(choices[index]);
  },

  bindSkipQuestionTap: function () {
    if (!this.canAnswer()) return;
    this._locked = true;
    this.advanceQuestion();
  },

  submitCurrentAnswer: function (answer) {
    if (!this.canAnswer() || !this._currentQuestion) return;
    this._locked = true;
    var question = this._currentQuestion;
    var data = question.viewData || {};
    var answerText = answer == null ? "" : String(answer);
    var expected = String(data.resultText || "");
    var correct = answerText === expected;
    var elapsed = Math.min(this._durationMs, Date.now() - this._battleStartAt);
    this._answers.push({
      qid: question.qid,
      answer: answerText
    });
    if (correct) {
      this._correctCount += 1;
      this._lastCorrectElapsedMs = elapsed;
    }
    this.setData({
      correctCount: this._correctCount,
      feedbackType: correct ? "ok" : "bad",
      feedbackText: correct ? "答对了 +1" : ("答错了，正确答案：" + expected)
    });
    var that = this;
    if (this._feedbackTimer) clearTimeout(this._feedbackTimer);
    this._feedbackTimer = setTimeout(function () {
      that._feedbackTimer = null;
      if (that._unloaded || that._finished) return;
      that.advanceQuestion();
    }, correct ? 380 : 760);
  },

  advanceQuestion: function () {
    if (this._finished) return;
    var next = this._currentIndex + 1;
    if (next >= this._questions.length) {
      this.finishBattle();
      return;
    }
    this.showQuestion(next);
  },

  finishBattle: function () {
    if (this._finished) return;
    this._finished = true;
    this._locked = true;
    this.stopBattleTimer();
    var elapsed = Math.min(this._durationMs, Math.max(0, Date.now() - this._battleStartAt));
    var usedMs = this._correctCount > 0 ? this._lastCorrectElapsedMs : elapsed;
    if (!isFinite(usedMs) || usedMs < 0) usedMs = 0;
    if (usedMs > this._durationMs) usedMs = this._durationMs;
    this._finalElapsedMs = Math.round(usedMs);
    this.submitBattle();
  },

  submitBattle: function () {
    if (this._submitting) return;
    if (!this._roomId) {
      this.setData({
        pageState: "submitError",
        errorText: "成绩提交失败，请返回首页重试"
      });
      return;
    }
    this._submitting = true;
    this.setData({
      pageState: "submitting",
      errorText: "",
      feedbackText: "",
      feedbackType: ""
    });
    var that = this;
    this.callBattle("submit", {
      roomId: this._roomId,
      answers: this._answers,
      elapsedMs: this._finalElapsedMs
    }).then(function (room) {
      that._submitting = false;
      if (that._unloaded) return;
      if (room && room.status === "finished") {
        that.stopPolling();
        that.showResult(room);
      } else {
        that.applyWaitingResult(room);
      }
    }).catch(function (err) {
      that._submitting = false;
      if (that._unloaded) return;
      console.error("提交对战成绩失败", err);
      that.setData({
        pageState: "submitError",
        errorText: "成绩提交失败，请检查网络后重试"
      });
    });
  },

  applyWaitingResult: function (room) {
    if (this._unloaded) return;
    var source = room || {};
    var myResult = source.myResult || {
      correct: this._correctCount,
      elapsedMs: this._finalElapsedMs
    };
    var opp = source.opponent || {};
    this.setData({
      pageState: "waitingResult",
      myCorrect: toInteger(myResult.correct, this._correctCount),
      myElapsedText: formatSeconds(myResult.elapsedMs),
      opponentFinished: !!source.opponentResult,
      opponentName: opp.nickName || this.data.opponentName,
      opponentInitial: opp.initial || this.data.opponentInitial
    });
    this._pollDeadline = Date.now() + RESULT_WAIT_MS;
    this.stopPolling();
    this.startPolling();
  },

  applyResultRoom: function (room) {
    if (!room) return;
    if (room.status === "finished") {
      this.stopPolling();
      this.showResult(room);
      return;
    }
    var patch = {};
    if (room.myResult) {
      patch.myCorrect = toInteger(room.myResult.correct, this.data.myCorrect);
      patch.myElapsedText = formatSeconds(room.myResult.elapsedMs);
    }
    if (room.opponent) {
      patch.opponentName = room.opponent.nickName || this.data.opponentName;
      patch.opponentInitial = room.opponent.initial || this.data.opponentInitial;
    }
    patch.opponentFinished = !!room.opponentResult;
    this.setData(patch);
  },

  handleResultTimeout: function () {
    this.stopPolling();
    if (this._unloaded || this.data.pageState !== "waitingResult") return;
    this.setData({
      pageState: "result",
      resultType: "draw",
      resultTitle: "等待超时",
      resultSubtitle: "对方暂未提交成绩，本局暂未结算",
      opponentCorrect: 0,
      opponentElapsedText: "--",
      opponentFinished: false
    });
  },

  showResult: function (room) {
    if (!room) return;
    var myResult = room.myResult || {};
    var oppResult = room.opponentResult || {};
    var myCorrect = toInteger(myResult.correct, 0);
    var oppCorrect = toInteger(oppResult.correct, 0);
    var myElapsed = Number(myResult.elapsedMs);
    var oppElapsed = Number(oppResult.elapsedMs);
    if (!isFinite(myElapsed) || myElapsed < 0) myElapsed = 0;
    if (!isFinite(oppElapsed) || oppElapsed < 0) oppElapsed = 0;
    var role = room.role || (room.isCreator ? "creator" : "guest");
    var winner = room.winner || "";
    var resultType = "draw";
    var title = "平局";
    var subtitle = "势均力敌，不分伯仲";
    if (winner === "creator" || winner === "guest") {
      if (winner === role) {
        resultType = "win";
        title = "你赢了！";
        subtitle = "腹有诗书，技高一筹";
      } else {
        resultType = "lose";
        title = "惜败";
        subtitle = "棋逢对手，再来一局定胜负";
      }
    }
    var me = room.me || {};
    var opp = room.opponent || {};
    this.setData({
      pageState: "result",
      isCreator: role === "creator",
      roomId: room.roomId || this._roomId,
      durationSec: toInteger(room.durationSec, this.data.durationSec),
      myName: me.nickName || this.data.myName,
      myInitial: me.initial || this.data.myInitial,
      opponentName: opp.nickName || this.data.opponentName,
      opponentInitial: opp.initial || this.data.opponentInitial,
      myCorrect: myCorrect,
      myElapsedText: formatSeconds(myElapsed),
      opponentCorrect: oppCorrect,
      opponentElapsedText: formatSeconds(oppElapsed),
      opponentFinished: !!room.opponentResult,
      resultType: resultType,
      resultTitle: title,
      resultSubtitle: subtitle
    });
  },

  goHome: function () {
    if (getCurrentPages().length > 1) {
      wx.navigateBack();
    } else {
      wx.reLaunch({
        url: "/pages/index/index"
      });
    }
  }
});
