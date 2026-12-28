var GRADE_LIST = [
    { beginnum: 0, endnum: 20, grade: "诗童" },
    { beginnum: 20, endnum: 50, grade: "诗才" },
    { beginnum: 50, endnum: 100, grade: "诗霸" },
    { beginnum: 100, endnum: 200, grade: "诗鬼" },
    { beginnum: 200, endnum: 400, grade: "诗魔" },
    { beginnum: 400, endnum: 700, grade: "诗神" },
    { beginnum: 700, endnum: 1000, grade: "诗圣" },
    { beginnum: 1000, endnum: 1300, grade: "诗仙" }
];

function randomInt(min, max, randomFn) {
    var random = randomFn || Math.random;
    return Math.floor(random() * (max - min + 1)) + min;
}

function pickDistinctIndices(pool, count, randomFn) {
    var available = pool.slice();
    var picked = [];
    while (picked.length < count && available.length) {
        var index = randomInt(0, available.length - 1, randomFn);
        picked.push(available.splice(index, 1)[0]);
    }
    return picked;
}

function hideTileForChar(wordlist, status, ch) {
    for (var i = 0; i < wordlist.length; i++) {
        if (status[i] === 1 && wordlist[i] === ch) {
            status[i] = 0;
            return;
        }
    }
}

function buildQuestionData(doc, randomFn) {
    if (!doc || !Array.isArray(doc.shicilist) || !doc.shicilist.length) return null;
    var item = doc.shicilist[0] || {};
    var rawAnswer = item.resulttext == null ? "" : String(item.resulttext);
    var selectText = item.selecttext == null ? "" : String(item.selecttext);
    var choices = selectText === "" ? [] : selectText.split("#");
    var topictype = Number(item.topictype) || 0;
    var wordMode = topictype !== 1;
    var itemtype = item.itemtype || "";
    var divider = rawAnswer.indexOf("#");
    var chars = rawAnswer.replace("#", "").split("");
    var answerText = chars.join("");
    var wordlist = doc.wordlist;

    if (wordlist === undefined || wordlist === null || wordlist === "" ||
        (Array.isArray(wordlist) && wordlist.length === 0)) {
        wordlist = choices.slice();
    }
    if (Array.isArray(wordlist)) {
        wordlist = wordlist.slice();
    } else {
        wordlist = String(wordlist).split("");
    }
    wordlist = wordlist.map(function(entry) {
        return String(entry);
    });

    var prefilled = [];
    if (divider !== -1) {
        var firstLineLength = divider;
        if (firstLineLength > 1) {
            prefilled.push(randomInt(1, firstLineLength - 1, randomFn));
        }
        if (divider < chars.length) {
            prefilled.push(randomInt(divider, chars.length - 1, randomFn));
        }
    } else if (chars.length >= 5) {
        var pool = [];
        for (var p = 1; p < chars.length; p++) pool.push(p);
        prefilled = pickDistinctIndices(pool, 2, randomFn);
    }

    var isPrefilled = {};
    prefilled.forEach(function(index) {
        isPrefilled[index] = true;
    });

    var show = [];
    var disabled = [];
    for (var i = 0; i < chars.length; i++) {
        if (isPrefilled[i]) {
            show.push(chars[i]);
            disabled.push(0);
        } else {
            show.push("");
            disabled.push(1);
        }
    }

    var status = wordlist.map(function() {
        return 1;
    });
    var hidePrefilled = itemtype === "看图猜诗词" ||
        (itemtype !== "填字题" && itemtype !== "文字线索题" && itemtype !== "读诗句猜谜");
    if (wordMode && hidePrefilled) {
        prefilled.forEach(function(index) {
            hideTileForChar(wordlist, status, chars[index]);
        });
    }

    var translateList = Array.isArray(doc.translateList) ? doc.translateList : [];
    var appreciationList = Array.isArray(doc.appreciationlist) ? doc.appreciationlist : [];
    var authorList = Array.isArray(doc.authorList) ? doc.authorList : [];
    var author = authorList.length ? String(authorList[0] || "").replace(/\\n/g, " \n") : "";
    var imageName = item.imagename || "";
    var leftAlignedTypes = {
        "单项选择题": true,
        "文字线索题": true,
        "读诗句猜谜": true
    };

    return {
        data: {
            wordlist: wordlist,
            wordShowStatus: status,
            resultText: answerText,
            resultTextShow: show,
            resultTextShowIsabled: disabled,
            resultSelecttext: choices,
            resuletextDisplay: wordMode,
            subjectalignleft: !!leftAlignedTypes[itemtype],
            subjectType: itemtype,
            imageName: imageName,
            imageHave: !!imageName,
            textcontent: item.content == null ? "" : String(item.content),
            totalcount: typeof doc.totalcount === "number" ? doc.totalcount : 1129
        },
        study: {
            item: item,
            shiciContent: item.shiciContent == null ? "" : String(item.shiciContent),
            translate: translateList.length ? String(translateList[0] || "") : "",
            appreciation: appreciationList.length ? String(appreciationList[0] || "") : "",
            author: author
        }
    };
}

function getGradeName(level) {
    for (var i = 0; i < GRADE_LIST.length; i++) {
        if (level > GRADE_LIST[i].beginnum && level <= GRADE_LIST[i].endnum) {
            return GRADE_LIST[i].grade;
        }
    }
    return "";
}

function getUpgradeGradeName(level) {
    if (level <= 1) return "";
    for (var i = 0; i < GRADE_LIST.length; i++) {
        if (level - 1 === GRADE_LIST[i].beginnum) {
            return GRADE_LIST[i].grade;
        }
    }
    return "";
}

module.exports = {
    buildQuestionData: buildQuestionData,
    getGradeName: getGradeName,
    getUpgradeGradeName: getUpgradeGradeName
};
