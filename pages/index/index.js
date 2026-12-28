var app = getApp();
var lunar = require("../../utils/lunar.js");
var dailyPoems = require("../../utils/dailyPoems.js");

var MAX_CANVAS_SIDE = 4096;
var PROMO_CODE_SRC = "/assets/mini-code.png";
var PROMO_CODE_DATA = require("../../utils/miniCodeData.js");
var dailyPoster = null;

function getDailyPoster() {
    if (!dailyPoster) {
        dailyPoster = require("../../utils/dailyPoster.js");
    }
    return dailyPoster;
}

function getTodayLunar() {
    return lunar.formatLunarDate(new Date());
}

function getPixelRatio() {
    try {
        if (wx.getWindowInfo) {
            var info = wx.getWindowInfo();
            if (info && info.pixelRatio) return info.pixelRatio;
        }
        var sys = wx.getSystemInfoSync();
        return (sys && sys.pixelRatio) || 2;
    } catch (err) {
        return 2;
    }
}

function posterKey(poem, lunarDate) {
    var item = poem || {};
    return [lunarDate || "", item.source || "", item.line || "", item.full || ""].join("|");
}

function exportCanvasImage(canvas) {
    return new Promise(function (resolve, reject) {
        wx.canvasToTempFilePath({
            canvas: canvas,
            fileType: "jpg",
            quality: 0.92,
            success: function (res) {
                if (res && res.tempFilePath) {
                    resolve(res.tempFilePath);
                } else {
                    reject(new Error("海报导出失败"));
                }
            },
            fail: function (err) {
                reject(err || new Error("海报导出失败"));
            }
        });
    });
}

function prepareCanvas(canvas, layout, ratio) {
    canvas.width = Math.round(layout.width * ratio);
    canvas.height = Math.round(layout.height * ratio);
    var ctx = canvas.getContext("2d");
    ctx.scale(ratio, ratio);
    return ctx;
}

function loadCanvasImage(canvas, sources) {
    return new Promise(function (resolve) {
        var list = [];
        for (var i = 0; i < sources.length; i++) {
            if (sources[i]) list.push(sources[i]);
        }
        if (!list.length) {
            resolve(null);
            return;
        }
        var index = 0;
        var settled = false;
        var timer = setTimeout(function () {
            finish(null);
        }, 2500);
        function finish(img) {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(img || null);
        }
        function attempt() {
            if (index >= list.length) {
                finish(null);
                return;
            }
            var src = list[index++];
            try {
                var img = canvas.createImage();
                img.onload = function () {
                    finish(img);
                };
                img.onerror = function () {
                    attempt();
                };
                img.src = src;
            } catch (err) {
                attempt();
            }
        }
        attempt();
    });
}

function normalizeProfile(profile) {
    var info = profile || {};
    var pass = Number(info.pass);
    var credit = Number(info.credit);
    var nickName = String(info.nickName || "").trim() || "诗友";
    var chars = Array.from(nickName);
    return {
        nickName: nickName,
        initial: chars[0] || "诗",
        pass: isFinite(pass) && pass > 0 ? Math.floor(pass) : 1,
        credit: isFinite(credit) && credit >= 0 ? Math.floor(credit) : 0,
        isGuest: !!info.isGuest
    };
}

function sameProfile(a, b) {
    return !!(a && b) &&
        a.nickName === b.nickName &&
        a.initial === b.initial &&
        a.pass === b.pass &&
        a.credit === b.credit &&
        a.isGuest === b.isGuest;
}

function getInitialProfile() {
    var cached = wx.getStorageSync("userInfo");
    return normalizeProfile(cached && cached.wxInfo);
}

Page({
    data: {
        dailyPoem: dailyPoems.getDailyPoem(),
        lunarDate: getTodayLunar(),
        userInfo: getInitialProfile(),
        posterVisible: false,
        posterLoading: false,
        posterPath: "",
        posterSaving: false,
        posterCanvasMounted: false
    },

    onShow: function () {
        var nextPoem = dailyPoems.getDailyPoem();
        var nextLunar = getTodayLunar();
        var nextKey = posterKey(nextPoem, nextLunar);
        if (nextKey !== posterKey(this.data.dailyPoem, this.data.lunarDate)) {
            var patch = {
                dailyPoem: nextPoem,
                lunarDate: nextLunar
            };
            if (this.data.posterVisible) patch.posterVisible = false;
            this.setData(patch);
        }
        this.refreshUser();
    },

    onUnload: function () {
        this._unloaded = true;
        this._userRequestId = (this._userRequestId || 0) + 1;
        this._posterGenerating = null;
    },

    refreshUser: function () {
        var that = this;
        var requestId = (this._userRequestId || 0) + 1;
        this._userRequestId = requestId;
        var cached = wx.getStorageSync("userInfo");
        if (cached && cached.wxInfo) {
            var cachedProfile = normalizeProfile(cached.wxInfo);
            if (!sameProfile(this.data.userInfo, cachedProfile)) {
                this.setData({
                    userInfo: cachedProfile
                });
            }
        }
        app.ensureUser().then(function (usrinfo) {
            if (that._unloaded || requestId !== that._userRequestId) return;
            var nextProfile = normalizeProfile(usrinfo && usrinfo.wxInfo);
            if (!sameProfile(that.data.userInfo, nextProfile)) {
                that.setData({
                    userInfo: nextProfile
                });
            }
        }).catch(function (err) {
            if (that._unloaded || requestId !== that._userRequestId) return;
            console.error("加载用户信息失败", err);
        });
    },

    bindHomePlayTap: function () {
        wx.navigateTo({
            url: "../home/home"
        });
    },

    goRank: function () {
        wx.navigateTo({
            url: "../rank/rank"
        });
    },

    goLogin: function () {
        var userInfo = this.data.userInfo || {};
        if (!userInfo.isGuest) return;
        wx.navigateTo({
            url: "../login2/login"
        });
    },

    goBattle: function () {
        wx.navigateTo({
            url: "../battle/battle"
        });
    },

    noop: function () {},

    openPoemPoster: function () {
        var poem = this.data.dailyPoem || {};
        var lunarDate = this.data.lunarDate;
        var key = posterKey(poem, lunarDate);
        var cache = this._posterCache;
        if (cache && cache.key === key && cache.posterPath) {
            this.setData({
                posterVisible: true,
                posterLoading: false,
                posterPath: cache.posterPath
            });
            return;
        }
        var that = this;
        var nextData = {
            posterVisible: true,
            posterLoading: true,
            posterPath: ""
        };
        if (!this.data.posterCanvasMounted) {
            nextData.posterCanvasMounted = true;
        }
        this.setData(nextData, function () {
            that.generatePoster();
        });
    },

    closePoemPoster: function () {
        this.setData({
            posterVisible: false
        });
    },

    retryPoster: function () {
        this.generatePoster();
    },

    getPosterCanvas: function () {
        if (this._posterCanvas) return Promise.resolve(this._posterCanvas);
        var that = this;
        return new Promise(function (resolve, reject) {
            var settled = false;
            var timer = setTimeout(function () {
                if (settled) return;
                settled = true;
                reject(new Error("获取海报画布超时"));
            }, 2000);
            var finish = function (node) {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                if (!node) {
                    reject(new Error("未找到海报画布"));
                    return;
                }
                that._posterCanvas = node;
                resolve(node);
            };
            try {
                wx.createSelectorQuery()
                    .select("#posterCanvas")
                    .fields({ node: true, size: true })
                    .exec(function (res) {
                        finish(res && res[0] && res[0].node);
                    });
            } catch (err) {
                finish(null);
            }
        });
    },

    renderPosterImages: function (poem, lunarDate) {
        return this.getPosterCanvas().then(function (canvas) {
            var poster = getDailyPoster();
            var measureCtx = canvas.getContext("2d");
            var posterLayout = poster.createPosterLayout(measureCtx, {
                poem: poem,
                lunarDate: lunarDate
            });
            var dpr = getPixelRatio();
            var posterRatio = Math.min(
                dpr,
                2,
                MAX_CANVAS_SIDE / Math.max(posterLayout.width, posterLayout.height)
            );
            var ctx = prepareCanvas(canvas, posterLayout, posterRatio);
            return loadCanvasImage(canvas, [PROMO_CODE_DATA, PROMO_CODE_SRC]).then(function (codeImg) {
                poster.paintPoster(ctx, posterLayout, { code: codeImg });
                return exportCanvasImage(canvas);
            }).then(function (posterPath) {
                var coverLayout = poster.createShareCoverLayout(ctx, {
                    poem: poem,
                    lunarDate: lunarDate
                });
                var coverRatio = Math.min(
                    dpr,
                    2,
                    MAX_CANVAS_SIDE / Math.max(coverLayout.width, coverLayout.height)
                );
                var coverCtx = prepareCanvas(canvas, coverLayout, coverRatio);
                poster.paintShareCover(coverCtx, coverLayout);
                return exportCanvasImage(canvas).then(function (coverPath) {
                    return {
                        posterPath: posterPath,
                        coverPath: coverPath
                    };
                }, function (err) {
                    console.warn("生成分享封面失败", err);
                    return {
                        posterPath: posterPath,
                        coverPath: ""
                    };
                });
            });
        });
    },

    generatePoster: function () {
        if (this._posterGenerating) return this._posterGenerating;
        var that = this;
        var poem = this.data.dailyPoem || {};
        var lunarDate = this.data.lunarDate;
        var key = posterKey(poem, lunarDate);
        this.setData({
            posterLoading: true,
            posterPath: ""
        });
        var task = this.renderPosterImages(poem, lunarDate).then(function (result) {
            that._posterGenerating = null;
            if (that._unloaded) return;
            that._posterCache = {
                key: key,
                posterPath: result.posterPath,
                coverPath: result.coverPath
            };
            if (that.data.posterVisible && posterKey(that.data.dailyPoem, that.data.lunarDate) === key) {
                that.setData({
                    posterLoading: false,
                    posterPath: result.posterPath
                });
            } else {
                that.setData({
                    posterLoading: false
                });
            }
        }).catch(function (err) {
            that._posterGenerating = null;
            console.error("生成今日一诗海报失败", err);
            if (that._unloaded) return;
            that.setData({
                posterLoading: false,
                posterPath: ""
            });
        });
        this._posterGenerating = task;
        return task;
    },

    previewPoster: function () {
        var path = this.data.posterPath;
        if (!path) return;
        wx.previewImage({
            current: path,
            urls: [path]
        });
    },

    onPosterImageError: function () {
        var path = this.data.posterPath;
        if (!path || this._posterGenerating) return;
        if (this._posterImageRetried === path) {
            this._posterCache = null;
            this.setData({
                posterPath: ""
            });
            return;
        }
        this._posterImageRetried = path;
        this._posterCache = null;
        this.generatePoster();
    },

    promptAlbumSetting: function () {
        wx.showModal({
            title: "需要相册权限",
            content: "请在设置中允许「保存到相册」，即可保存今日一诗海报。",
            confirmText: "去设置",
            cancelText: "取消",
            success: function (res) {
                if (res.confirm) {
                    wx.openSetting({});
                }
            }
        });
    },

    savePoster: function () {
        var path = this.data.posterPath;
        if (!path || this.data.posterSaving) return;
        var that = this;
        this.setData({
            posterSaving: true
        });
        wx.saveImageToPhotosAlbum({
            filePath: path,
            success: function () {
                wx.showToast({
                    title: "已保存到相册",
                    icon: "success"
                });
            },
            fail: function (err) {
                var msg = (err && err.errMsg) || "";
                if (msg.indexOf("cancel") >= 0) return;
                if (/auth|deny|denied|permission|privacy|authorize/i.test(msg)) {
                    that.promptAlbumSetting();
                } else {
                    wx.showToast({
                        title: "保存失败，请重试",
                        icon: "none"
                    });
                }
            },
            complete: function () {
                if (that._unloaded) return;
                that.setData({
                    posterSaving: false
                });
            }
        });
    },

    sharePoster: function () {
        var path = this.data.posterPath;
        if (!path) return;
        var that = this;
        if (typeof wx.showShareImageMenu === "function") {
            wx.showShareImageMenu({
                path: path,
                fail: function (err) {
                    var msg = (err && err.errMsg) || "";
                    if (msg.indexOf("cancel") >= 0) return;
                    if (msg.indexOf("not support") >= 0 || msg.indexOf("not exist") >= 0 ||
                        msg.indexOf("function") >= 0) {
                        that.savePoster();
                    } else {
                        wx.showToast({
                            title: "分享失败，请重试",
                            icon: "none"
                        });
                    }
                }
            });
        } else {
            this.savePoster();
        }
    },

    getPosterSharePayload: function (withPrefix) {
        if (!this.data.posterVisible) return null;
        var poem = this.data.dailyPoem || {};
        var quote = String(poem.line || "").replace(/\s+/g, "");
        var source = String(poem.source || "").trim();
        if (!quote && !source) return null;
        var title = (withPrefix ? "今日一诗｜" : "") + quote + (source ? " —— " + source : "");
        var payload = {
            title: title,
            path: "/pages/index/index"
        };
        var cache = this._posterCache;
        if (cache && cache.coverPath &&
            cache.key === posterKey(poem, this.data.lunarDate)) {
            payload.imageUrl = cache.coverPath;
        }
        return payload;
    },

    onShareAppMessage: function () {
        var payload = this.getPosterSharePayload(true);
        if (payload) return payload;
        return {
            title: "我在玩《日课一诗》，每日一首诗，答题闯关，你也来试试！",
            path: "/pages/index/index"
        };
    },

    onShareTimeline: function () {
        var payload = this.getPosterSharePayload(false);
        if (payload) return payload;
        return {
            title: "大鹏一日同风起，扶摇直上九万里。",
            path: "/pages/index/index"
        };
    }
});
