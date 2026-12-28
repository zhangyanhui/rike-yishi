var SERIF_STACK = '"Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", serif';

var POSTER_WIDTH = 750;
var CONTENT_LEFT = 74;
var CONTENT_WIDTH = 602;
var CENTER_X = POSTER_WIDTH / 2;
var MIN_POSTER_HEIGHT = 800;
var POSTER_PADDING = 80;
var AUTHOR_GAP = 26;
var AUTHOR_DIVIDER_GAP = 40;
var DIVIDER_BODY_GAP = 36;
var PROMO_HEIGHT = 196;
var PROMO_CODE_SIZE = 132;
var PROMO_CODE_PAD = 5;

var COVER_WIDTH = 750;
var COVER_HEIGHT = 600;

var EYEBROW_Y = 112;
var LUNAR_Y = 158;

var COLORS = {
    paperTop: "#fcf9f2",
    paperMid: "#f7f1e5",
    paperBottom: "#efe7d6",
    ink: "#1f4a41",
    body: "#36574e",
    green: "#2f6b5e",
    gold: "#b8944d",
    goldDeep: "#8a6f3d",
    muted: "#7a8178",
    cream: "#f8f4ea"
};

function fontString(size, weight) {
    return (weight || 400) + " " + size + "px " + SERIF_STACK;
}

function setFont(ctx, size, weight) {
    ctx.font = fontString(size, weight);
}

function measure(ctx, text) {
    return ctx.measureText(String(text || "")).width;
}

function charLength(text) {
    return Array.from(String(text || "")).length;
}

function compact(text) {
    return String(text || "").replace(/\s+/g, "");
}

function parseSource(source) {
    var text = String(source || "").trim();
    var open = text.indexOf("《");
    var close = text.lastIndexOf("》");
    if (open > 0 && close > open) {
        return {
            author: text.slice(0, open).trim(),
            title: text.slice(open + 1, close).trim()
        };
    }
    return {
        author: "",
        title: text || "无题"
    };
}

function splitClauses(full) {
    var result = [];
    var lines = String(full || "").split("\n");
    var pattern = /[^，。！？；：]+[，。！？；：]?[」』”’]*/g;
    for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        if (!line) continue;
        var matches = line.match(pattern);
        if (matches && matches.length) {
            for (var j = 0; j < matches.length; j++) {
                var part = matches[j].trim();
                if (part) result.push(part);
            }
        } else {
            result.push(line);
        }
    }
    return result;
}

function isClosingPunctuation(ch) {
    return /[，。！？；：、」』”’》）]/.test(ch);
}

function wrapText(ctx, text, maxWidth) {
    var value = String(text || "");
    if (!value) return [""];
    if (measure(ctx, value) <= maxWidth) return [value];
    var chars = Array.from(value);
    var lines = [];
    var current = "";
    for (var i = 0; i < chars.length; i++) {
        var ch = chars[i];
        var candidate = current + ch;
        if (current && measure(ctx, candidate) > maxWidth) {
            if (isClosingPunctuation(ch)) {
                lines.push(candidate);
                current = "";
            } else {
                lines.push(current);
                current = ch;
            }
        } else {
            current = candidate;
        }
    }
    if (current) lines.push(current);
    return lines.length ? lines : [value];
}

function fitFontSize(ctx, text, maxWidth, maxSize, minSize, weight) {
    var size = maxSize;
    while (size > minSize) {
        setFont(ctx, size, weight);
        if (measure(ctx, text) <= maxWidth) break;
        size -= 2;
    }
    setFont(ctx, size, weight);
    return size;
}

function isQuoteLine(line, quoteParts, quoteCombined) {
    var value = compact(line);
    if (!value) return false;
    if (quoteParts.indexOf(value) >= 0) return true;
    if (quoteCombined && value.indexOf(quoteCombined) >= 0) return true;
    if (quoteCombined && value.length >= 4 && quoteCombined.indexOf(value) >= 0) return true;
    return false;
}

function makeBlocks(ctx, lines, quoteParts, quoteCombined, maxWidth) {
    var blocks = [];
    for (var i = 0; i < lines.length; i++) {
        var text = String(lines[i] || "").trim();
        if (!text) continue;
        var pieces = wrapText(ctx, text, maxWidth);
        var rows = [];
        for (var j = 0; j < pieces.length; j++) {
            rows.push({
                text: pieces[j],
                width: Math.min(measure(ctx, pieces[j]), maxWidth)
            });
        }
        blocks.push({
            rows: rows,
            highlight: isQuoteLine(text, quoteParts, quoteCombined)
        });
    }
    return blocks;
}

function flattenBlocks(blocks) {
    var rows = [];
    for (var i = 0; i < blocks.length; i++) {
        var block = blocks[i];
        for (var j = 0; j < block.rows.length; j++) {
            rows.push({
                text: block.rows[j].text,
                width: block.rows[j].width,
                highlight: block.highlight
            });
        }
    }
    return rows;
}

function singleColumnFontSize(maxLen) {
    if (maxLen <= 6) return 38;
    if (maxLen <= 8) return 36;
    var size = Math.min(34, Math.floor((CONTENT_WIDTH - 12) / Math.max(maxLen, 1)));
    return Math.max(22, size);
}

function buildSingleColumn(ctx, lines, quoteParts, quoteCombined) {
    var maxLen = 0;
    for (var i = 0; i < lines.length; i++) {
        maxLen = Math.max(maxLen, charLength(lines[i]));
    }
    var fontSize = singleColumnFontSize(maxLen);
    var lineHeight = Math.round(fontSize * 1.86);
    setFont(ctx, fontSize, 400);
    var blocks = makeBlocks(ctx, lines, quoteParts, quoteCombined, CONTENT_WIDTH);
    var rows = flattenBlocks(blocks);
    return {
        fontSize: fontSize,
        lineHeight: lineHeight,
        columns: [{
            centerX: CENTER_X,
            maxWidth: CONTENT_WIDTH,
            rows: rows
        }],
        bodyHeight: rows.length * lineHeight
    };
}

function createPosterLayout(ctx, options) {
    var opts = options || {};
    var poem = opts.poem || {};
    var parsed = parseSource(poem.source);
    var title = parsed.title || "无题";
    var author = parsed.author || "";
    var full = String(poem.full || poem.line || "");

    var quoteParts = String(poem.line || "").split("\n").map(compact).filter(function (item) {
        return !!item;
    });
    var quoteCombined = compact(poem.line);

    var lines = splitClauses(full);
    if (!lines.length) {
        lines = String(full || "").split("\n").map(function (item) {
            return item.trim();
        }).filter(function (item) {
            return !!item;
        });
    }
    if (!lines.length) lines = [String(poem.line || "") || "无题"];

    var titleSize = fitFontSize(ctx, title, CONTENT_WIDTH, 46, 28, 600);
    var titleLines = wrapText(ctx, title, CONTENT_WIDTH);
    var titleLineHeight = Math.round(titleSize * 1.34);
    var titleHeight = titleLines.length * titleLineHeight;

    var body = buildSingleColumn(ctx, lines, quoteParts, quoteCombined);
    var headerHeight = titleHeight + AUTHOR_GAP + AUTHOR_DIVIDER_GAP + DIVIDER_BODY_GAP;
    var contentHeight = headerHeight + body.bodyHeight;
    var height = Math.max(
        MIN_POSTER_HEIGHT,
        Math.ceil(contentHeight + POSTER_PADDING * 2 + PROMO_HEIGHT)
    );
    var usableHeight = height - PROMO_HEIGHT;
    var blockTop = Math.max(60, Math.floor((usableHeight - contentHeight) / 2));
    var authorY = blockTop + titleHeight + AUTHOR_GAP;
    var dividerY = authorY + AUTHOR_DIVIDER_GAP;
    var bodyTop = dividerY + DIVIDER_BODY_GAP;
    var footerTop = height - 34 - PROMO_HEIGHT;

    return {
        width: POSTER_WIDTH,
        height: height,
        title: {
            lines: titleLines,
            fontSize: titleSize,
            lineHeight: titleLineHeight,
            top: blockTop
        },
        author: author,
        authorY: authorY,
        dividerY: dividerY,
        body: {
            top: bodyTop,
            fontSize: body.fontSize,
            lineHeight: body.lineHeight,
            columns: body.columns
        },
        promo: {
            dividerY: footerTop + 4,
            centerY: footerTop + 4 + PROMO_HEIGHT / 2,
            codeX: CONTENT_LEFT + 2,
            codeY: footerTop + 4 + (PROMO_HEIGHT - PROMO_CODE_SIZE) / 2 - 2,
            codeSize: PROMO_CODE_SIZE,
            codePad: PROMO_CODE_PAD,
            textX: CONTENT_LEFT + 2 + PROMO_CODE_SIZE + 26
        }
    };
}

function roundedRectPath(ctx, x, y, width, height, radius) {
    var r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + width - r, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + r);
    ctx.lineTo(x + width, y + height - r);
    ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    ctx.lineTo(x + r, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
}

function measureTracked(ctx, text, spacing) {
    var chars = Array.from(String(text || ""));
    var total = 0;
    for (var i = 0; i < chars.length; i++) {
        total += measure(ctx, chars[i]);
        if (i < chars.length - 1) total += spacing;
    }
    return total;
}

function drawTrackedText(ctx, text, centerX, centerY, spacing, color) {
    var chars = Array.from(String(text || ""));
    if (!chars.length) return;
    var widths = [];
    var total = 0;
    for (var i = 0; i < chars.length; i++) {
        var w = measure(ctx, chars[i]);
        widths.push(w);
        total += w;
        if (i < chars.length - 1) total += spacing;
    }
    var x = centerX - total / 2;
    ctx.save();
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (var j = 0; j < chars.length; j++) {
        ctx.fillText(chars[j], x + widths[j] / 2, centerY);
        x += widths[j] + spacing;
    }
    ctx.restore();
}

function drawTrackedTextLeft(ctx, text, leftX, centerY, spacing, color) {
    var chars = Array.from(String(text || ""));
    if (!chars.length) return 0;
    var widths = [];
    var total = 0;
    for (var i = 0; i < chars.length; i++) {
        var w = measure(ctx, chars[i]);
        widths.push(w);
        total += w;
        if (i < chars.length - 1) total += spacing;
    }
    var x = leftX;
    ctx.save();
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (var j = 0; j < chars.length; j++) {
        ctx.fillText(chars[j], x + widths[j] / 2, centerY);
        x += widths[j] + spacing;
    }
    ctx.restore();
    return total;
}

function paintInkLandscape(ctx, width, height, maxHeight, bottomInset) {
    var h = Math.max(24, maxHeight || 120);
    var left = 34;
    var right = width - 34;
    var bottom = height - 34 - (bottomInset || 0);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(left, bottom);
    ctx.lineTo(left, bottom - h * 0.55);
    ctx.quadraticCurveTo(150, bottom - h * 0.98, 272, bottom - h * 0.52);
    ctx.quadraticCurveTo(370, bottom - h * 0.9, 468, bottom - h * 0.58);
    ctx.quadraticCurveTo(590, bottom - h * 1.02, right, bottom - h * 0.48);
    ctx.lineTo(right, bottom);
    ctx.closePath();
    ctx.fillStyle = "rgba(47, 107, 94, 0.06)";
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(left, bottom);
    ctx.lineTo(left, bottom - h * 0.26);
    ctx.quadraticCurveTo(126, bottom - h * 0.64, 250, bottom - h * 0.28);
    ctx.quadraticCurveTo(340, bottom - h * 0.55, 444, bottom - h * 0.22);
    ctx.quadraticCurveTo(566, bottom - h * 0.62, right, bottom - h * 0.27);
    ctx.lineTo(right, bottom);
    ctx.closePath();
    ctx.fillStyle = "rgba(31, 74, 65, 0.085)";
    ctx.fill();

    ctx.strokeStyle = "rgba(184, 148, 77, 0.16)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(left + 24, bottom - h * 0.16);
    ctx.quadraticCurveTo(width / 2, bottom - h * 0.26, right - 24, bottom - h * 0.15);
    ctx.stroke();
    ctx.restore();
}

function paintPaperGrain(ctx, width, height) {
    var state = 20261227;
    function next() {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 4294967296;
    }
    var i;
    var area = width * height;
    var darkCount = Math.round(area / 110);
    var lightCount = Math.round(area / 150);
    ctx.save();

    ctx.strokeStyle = "rgba(47, 74, 65, 0.018)";
    ctx.lineWidth = 1;
    for (var y = 28; y < height - 28; y += 6) {
        ctx.beginPath();
        ctx.moveTo(28, y + 0.5);
        ctx.lineTo(width - 28, y + 0.5);
        ctx.stroke();
    }

    for (i = 0; i < darkCount; i++) {
        var dx = next() * width;
        var dy = next() * height;
        var da = 0.03 + next() * 0.055;
        ctx.fillStyle = "rgba(47, 74, 65, " + da.toFixed(2) + ")";
        ctx.fillRect(dx, dy, 1 + next() * 0.8, 1 + next() * 0.8);
    }

    for (i = 0; i < lightCount; i++) {
        var lx = next() * width;
        var ly = next() * height;
        var la = 0.05 + next() * 0.07;
        ctx.fillStyle = "rgba(255, 252, 244, " + la.toFixed(2) + ")";
        ctx.fillRect(lx, ly, 1 + next() * 0.8, 1 + next() * 0.8);
    }

    for (i = 0; i < 120; i++) {
        var x = 30 + next() * (width - 60);
        var y2 = 30 + next() * (height - 60);
        var len = 4 + next() * 12;
        var angle = (next() - 0.5) * 0.5;
        ctx.strokeStyle = i % 4 === 0 ? "rgba(184, 148, 77, 0.12)" : "rgba(75, 66, 48, 0.05)";
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(x, y2);
        ctx.lineTo(x + Math.cos(angle) * len, y2 + Math.sin(angle) * len);
        ctx.stroke();
    }
    for (i = 0; i < 28; i++) {
        ctx.fillStyle = "rgba(184, 148, 77, 0.13)";
        ctx.beginPath();
        ctx.arc(40 + next() * (width - 80), 40 + next() * (height - 80), 0.6 + next() * 1.2, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.restore();
}

function paintCornerOrnaments(ctx, width, height) {
    var inset = 44;
    var size = 42;
    function corner(x, y, flipX, flipY) {
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(flipX, flipY);
        ctx.strokeStyle = "rgba(184, 148, 77, 0.82)";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(0, size);
        ctx.lineTo(0, 0);
        ctx.lineTo(size, 0);
        ctx.stroke();

        ctx.strokeStyle = "rgba(47, 107, 94, 0.58)";
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(9, size - 8);
        ctx.lineTo(9, 9);
        ctx.lineTo(size - 8, 9);
        ctx.stroke();

        ctx.strokeStyle = "rgba(184, 148, 77, 0.62)";
        ctx.lineWidth = 1;
        ctx.strokeRect(18, 18, 14, 14);
        ctx.fillStyle = "rgba(47, 107, 94, 0.62)";
        ctx.beginPath();
        ctx.arc(25, 25, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
    corner(inset, inset, 1, 1);
    corner(width - inset, inset, -1, 1);
    corner(inset, height - inset, 1, -1);
    corner(width - inset, height - inset, -1, -1);
}

function paintTitleHalo(ctx, centerY) {
    ctx.save();
    var halo = ctx.createRadialGradient(CENTER_X, centerY, 0, CENTER_X, centerY, 170);
    halo.addColorStop(0, "rgba(184, 148, 77, 0.2)");
    halo.addColorStop(0.55, "rgba(184, 148, 77, 0.07)");
    halo.addColorStop(1, "rgba(184, 148, 77, 0)");
    ctx.fillStyle = halo;
    ctx.fillRect(CENTER_X - 180, centerY - 180, 360, 360);
    ctx.restore();
}

function paintTitleCrest(ctx, y) {
    var half = 62;
    var gap = 12;
    ctx.save();
    ctx.strokeStyle = "rgba(184, 148, 77, 0.55)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(CENTER_X - half, y);
    ctx.quadraticCurveTo(CENTER_X - half + 16, y - 7, CENTER_X - gap - 10, y);
    ctx.moveTo(CENTER_X + gap + 10, y);
    ctx.quadraticCurveTo(CENTER_X + half - 16, y - 7, CENTER_X + half, y);
    ctx.stroke();

    ctx.fillStyle = COLORS.gold;
    ctx.beginPath();
    ctx.moveTo(CENTER_X, y - 4.5);
    ctx.lineTo(CENTER_X + 4.5, y);
    ctx.lineTo(CENTER_X, y + 4.5);
    ctx.lineTo(CENTER_X - 4.5, y);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

function paintAuthorLine(ctx, author, centerY) {
    if (!author) return;
    var spacing = 2;
    setFont(ctx, 26, 400);
    drawTrackedText(ctx, author, CENTER_X, centerY, spacing, "#6f766d");
}

function paintPaper(ctx, width, height, watermarkSize, landscapeHeight, landscapeInset) {
    ctx.save();
    var bg = ctx.createLinearGradient(0, 0, 0, height);
    bg.addColorStop(0, COLORS.paperTop);
    bg.addColorStop(0.56, COLORS.paperMid);
    bg.addColorStop(1, COLORS.paperBottom);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    var greenGlow = ctx.createRadialGradient(width - 70, 80, 0, width - 70, 80, 360);
    greenGlow.addColorStop(0, "rgba(47, 107, 94, 0.08)");
    greenGlow.addColorStop(1, "rgba(47, 107, 94, 0)");
    ctx.fillStyle = greenGlow;
    ctx.fillRect(0, 0, width, 520);

    var goldGlow = ctx.createRadialGradient(30, height - 120, 0, 30, height - 120, 400);
    goldGlow.addColorStop(0, "rgba(184, 148, 77, 0.12)");
    goldGlow.addColorStop(1, "rgba(184, 148, 77, 0)");
    ctx.fillStyle = goldGlow;
    ctx.fillRect(0, Math.max(0, height - 520), width, Math.min(520, height));

    if (landscapeHeight) {
        paintInkLandscape(ctx, width, height, landscapeHeight, landscapeInset || 0);
    }
    paintPaperGrain(ctx, width, height);

    ctx.font = fontString(watermarkSize, 400);
    ctx.fillStyle = "rgba(47, 107, 94, 0.045)";
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.fillText("诗", width - 34, height - 18);

    ctx.strokeStyle = "rgba(184, 148, 77, 0.55)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(24, 24, width - 48, height - 48);

    ctx.strokeStyle = "rgba(184, 148, 77, 0.28)";
    ctx.lineWidth = 0.8;
    ctx.strokeRect(34, 34, width - 68, height - 68);
    ctx.restore();
}

function paintHeader(ctx, lunarDate, withDate) {
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    setFont(ctx, 22, 600);
    var eyebrowWidth = measureTracked(ctx, "今日一诗", 6);
    var dotX = CENTER_X - eyebrowWidth / 2 - 26;
    ctx.fillStyle = "rgba(184, 148, 77, 0.18)";
    ctx.beginPath();
    ctx.arc(dotX, EYEBROW_Y, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = COLORS.gold;
    ctx.beginPath();
    ctx.arc(dotX, EYEBROW_Y, 3.5, 0, Math.PI * 2);
    ctx.fill();
    drawTrackedText(ctx, "今日一诗", CENTER_X, EYEBROW_Y, 6, COLORS.green);

    if (withDate) {
        setFont(ctx, 23, 400);
        ctx.fillStyle = COLORS.goldDeep;
        ctx.fillText(lunarDate, CENTER_X, LUNAR_Y);
    }
    ctx.restore();
}

function paintOrnamentDivider(ctx, y) {
    var half = 112;
    var gap = 14;
    ctx.save();
    ctx.strokeStyle = "rgba(184, 148, 77, 0.55)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(CENTER_X - half, y);
    ctx.lineTo(CENTER_X - gap, y);
    ctx.moveTo(CENTER_X + gap, y);
    ctx.lineTo(CENTER_X + half, y);
    ctx.stroke();

    ctx.fillStyle = COLORS.gold;
    ctx.beginPath();
    ctx.moveTo(CENTER_X, y - 5);
    ctx.lineTo(CENTER_X + 5, y);
    ctx.lineTo(CENTER_X, y + 5);
    ctx.lineTo(CENTER_X - 5, y);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

function paintBrand(ctx, centerY) {
    var seal = 32;
    var gap = 14;
    var spacing = 3;
    setFont(ctx, 22, 600);
    var text = "日课一诗";
    var textWidth = measureTracked(ctx, text, spacing);
    var totalWidth = seal + gap + textWidth;
    var startX = CENTER_X - totalWidth / 2;

    ctx.save();
    roundedRectPath(ctx, startX, centerY - seal / 2, seal, seal, 8);
    ctx.fillStyle = COLORS.green;
    ctx.fill();
    ctx.strokeStyle = "rgba(216, 190, 138, 0.45)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    setFont(ctx, 18, 600);
    ctx.fillStyle = COLORS.cream;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("诗", startX + seal / 2, centerY + 0.5);

    setFont(ctx, 22, 600);
    drawTrackedText(ctx, text, startX + seal + gap + textWidth / 2, centerY, spacing, COLORS.green);
    ctx.restore();
}

function paintBody(ctx, body) {
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    for (var c = 0; c < body.columns.length; c++) {
        var column = body.columns[c];
        var rows = column.rows || [];
        var i = 0;
        while (i < rows.length) {
            if (rows[i].highlight) {
                var end = i;
                var maxWidth = 0;
                while (end < rows.length && rows[end].highlight) {
                    maxWidth = Math.max(maxWidth, rows[end].width);
                    end++;
                }
                var washWidth = Math.min(column.maxWidth + 12, maxWidth + 48);
                var washTop = body.top + i * body.lineHeight + 4;
                var washHeight = (end - i) * body.lineHeight - 8;
                roundedRectPath(
                    ctx,
                    column.centerX - washWidth / 2,
                    washTop,
                    washWidth,
                    washHeight,
                    16
                );
                ctx.fillStyle = "rgba(184, 148, 77, 0.13)";
                ctx.fill();
                ctx.strokeStyle = "rgba(184, 148, 77, 0.32)";
                ctx.lineWidth = 1;
                ctx.stroke();
                i = end;
            } else {
                i++;
            }
        }

        for (var r = 0; r < rows.length; r++) {
            var row = rows[r];
            setFont(ctx, body.fontSize, row.highlight ? 600 : 400);
            ctx.fillStyle = row.highlight ? COLORS.ink : COLORS.body;
            ctx.fillText(row.text, column.centerX, body.top + r * body.lineHeight + body.lineHeight / 2);
        }
    }
    ctx.restore();
}

function paintPromoFooter(ctx, layout, assets) {
    var promo = layout.promo;
    if (!promo) return;
    var code = assets && assets.code;

    ctx.save();
    ctx.strokeStyle = "rgba(184, 148, 77, 0.32)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(CONTENT_LEFT + 26, promo.dividerY);
    ctx.lineTo(POSTER_WIDTH - CONTENT_LEFT - 26, promo.dividerY);
    ctx.stroke();
    ctx.restore();

    var half = promo.codeSize / 2;
    var cx = promo.codeX + half;
    var cy = promo.codeY + half;
    var outer = half + promo.codePad;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, outer, 0, Math.PI * 2);
    ctx.fillStyle = "#fffdf8";
    ctx.shadowColor = "rgba(75, 66, 48, 0.16)";
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    ctx.fill();
    ctx.restore();

    if (code) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, half, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(code, promo.codeX, promo.codeY, promo.codeSize, promo.codeSize);
        ctx.restore();
    } else {
        ctx.save();
        setFont(ctx, 46, 600);
        ctx.fillStyle = COLORS.green;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("诗", cx, cy + 1);
        ctx.restore();
    }

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, outer, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(184, 148, 77, 0.55)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    ctx.save();
    setFont(ctx, 21, 600);
    drawTrackedTextLeft(ctx, "微信搜一搜", promo.textX, promo.centerY - 26, 2, COLORS.goldDeep);

    setFont(ctx, 40, 600);
    drawTrackedTextLeft(ctx, "日课一诗", promo.textX, promo.centerY + 20, 5, COLORS.ink);
    ctx.restore();
}

function paintPoster(ctx, layout, assets) {
    var firstColumn = layout.body.columns[0] || { rows: [] };
    var bodyBottom = layout.body.top + firstColumn.rows.length * layout.body.lineHeight;
    var bottomGap = layout.height - 34 - bodyBottom;
    var landscapeHeight = Math.max(0, Math.min(120, bottomGap - PROMO_HEIGHT - 16));
    paintPaper(ctx, layout.width, layout.height, 290, landscapeHeight, PROMO_HEIGHT + 4);
    paintCornerOrnaments(ctx, layout.width, layout.height);

    var titleHeight = layout.title.lines.length * layout.title.lineHeight;
    paintTitleHalo(ctx, layout.title.top + titleHeight / 2);
    paintTitleCrest(ctx, layout.title.top - 14);

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    setFont(ctx, layout.title.fontSize, 600);
    ctx.fillStyle = COLORS.ink;
    for (var i = 0; i < layout.title.lines.length; i++) {
        var lineCenterY = layout.title.top + i * layout.title.lineHeight + layout.title.lineHeight / 2;
        ctx.fillText(layout.title.lines[i], CENTER_X, lineCenterY);
    }
    paintAuthorLine(ctx, layout.author, layout.authorY);
    ctx.restore();

    paintOrnamentDivider(ctx, layout.dividerY);
    paintBody(ctx, layout.body);
    paintPromoFooter(ctx, layout, assets);
}

function createShareCoverLayout(ctx, options) {
    var opts = options || {};
    var poem = opts.poem || {};
    var lunarDate = String(opts.lunarDate || "农历今日");
    var quoteLines = String(poem.line || "").split("\n").map(function (item) {
        return item.trim();
    }).filter(function (item) {
        return !!item;
    });
    if (!quoteLines.length) quoteLines = [String(poem.line || "")];

    var maxLen = 0;
    for (var i = 0; i < quoteLines.length; i++) {
        maxLen = Math.max(maxLen, charLength(quoteLines[i]));
    }
    var fontSize = Math.max(26, Math.min(44, Math.floor((CONTENT_WIDTH - 16) / Math.max(maxLen, 1))));
    setFont(ctx, fontSize, 600);
    var wrapped = [];
    for (var j = 0; j < quoteLines.length; j++) {
        var pieces = wrapText(ctx, quoteLines[j], CONTENT_WIDTH);
        for (var k = 0; k < pieces.length; k++) {
            wrapped.push(pieces[k]);
        }
    }
    var lineHeight = Math.round(fontSize * 1.64);
    var quoteTop = 228;
    var quoteHeight = wrapped.length * lineHeight;
    var sourceY = quoteTop + quoteHeight + 34;

    return {
        width: COVER_WIDTH,
        height: COVER_HEIGHT,
        lunarDate: lunarDate,
        quote: {
            lines: wrapped,
            fontSize: fontSize,
            lineHeight: lineHeight,
            top: quoteTop
        },
        source: String(poem.source || ""),
        sourceY: sourceY,
        dividerY: 198,
        footerDividerY: 456,
        brandCenterY: 516
    };
}

function paintShareCover(ctx, layout) {
    paintPaper(ctx, layout.width, layout.height, 190);
    paintHeader(ctx, layout.lunarDate, true);
    paintOrnamentDivider(ctx, layout.dividerY);

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    setFont(ctx, layout.quote.fontSize, 600);
    ctx.fillStyle = COLORS.ink;
    for (var i = 0; i < layout.quote.lines.length; i++) {
        var centerY = layout.quote.top + i * layout.quote.lineHeight + layout.quote.lineHeight / 2;
        ctx.fillText(layout.quote.lines[i], CENTER_X, centerY);
    }

    if (layout.source) {
        setFont(ctx, 24, 400);
        ctx.fillStyle = COLORS.muted;
        ctx.fillText(layout.source, CENTER_X, layout.sourceY);
    }

    ctx.strokeStyle = "rgba(184, 148, 77, 0.26)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(CONTENT_LEFT + 40, layout.footerDividerY);
    ctx.lineTo(COVER_WIDTH - CONTENT_LEFT - 40, layout.footerDividerY);
    ctx.stroke();
    ctx.restore();

    paintBrand(ctx, layout.brandCenterY);
}

module.exports = {
    POSTER_WIDTH: POSTER_WIDTH,
    COVER_WIDTH: COVER_WIDTH,
    COVER_HEIGHT: COVER_HEIGHT,
    createPosterLayout: createPosterLayout,
    paintPoster: paintPoster,
    createShareCoverLayout: createShareCoverLayout,
    paintShareCover: paintShareCover
};
