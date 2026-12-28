const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const _ = db.command
const ROOM_COLLECTION = 'battle_rooms'
const QUESTION_COLLECTION = 'shici_info'
const DURATION_SEC = 60
const QUESTION_COUNT = 40
const MAX_LEVEL = 1129
const ROOM_CODE_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
const ROOM_CODE_LEN = 6
const ACTIVE_ROOM_STATUS = ['waiting', 'playing']

function ok(data) {
  return Object.assign({ ok: true }, data || {})
}

function fail(code, message) {
  return { ok: false, code: code, message: message }
}

function isCollectionMissing(err) {
  if (!err) return false
  var code = err.errCode != null ? err.errCode : err.code
  var msg = String(err.message || err.errMsg || '')
  return code === -502005 || code === 'DATABASE_COLLECTION_NOT_EXIST' ||
    /collection.*not exist|集合不存在/i.test(msg)
}

async function createRoomCollection() {
  if (typeof db.createCollection !== 'function') return false
  try {
    await db.createCollection(ROOM_COLLECTION)
    return true
  } catch (err) {
    var msg = String(err.message || err.errMsg || '')
    if (/exist/i.test(msg)) return true
    console.error('create battle_rooms collection failed', err)
    return false
  }
}

async function withRoomCollection(handler) {
  try {
    return await handler()
  } catch (err) {
    if (!isCollectionMissing(err)) throw err
    var created = await createRoomCollection()
    if (!created) {
      return fail('DB_NOT_READY', '对战房间集合尚未创建，请在云开发控制台创建 battle_rooms 集合')
    }
    return await handler()
  }
}

function normalizeRoomId(value) {
  var id = value == null ? '' : String(value).trim()
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return ''
  return id
}

function normalizeRoomCode(value) {
  var code = value == null ? '' : String(value).trim().toUpperCase().replace(/[^0-9A-Z]/g, '')
  if (code.length !== ROOM_CODE_LEN) return ''
  for (var i = 0; i < code.length; i++) {
    if (ROOM_CODE_CHARS.indexOf(code.charAt(i)) < 0) return ''
  }
  return code
}

function randomRoomCode() {
  var code = ''
  for (var i = 0; i < ROOM_CODE_LEN; i++) {
    code += ROOM_CODE_CHARS.charAt(Math.floor(Math.random() * ROOM_CODE_CHARS.length))
  }
  return code
}

async function generateRoomCode() {
  for (var attempt = 0; attempt < 8; attempt++) {
    var code = randomRoomCode()
    var res = await db.collection(ROOM_COLLECTION).where({
      roomCode: code,
      status: _.in(ACTIVE_ROOM_STATUS)
    }).count()
    if (!res || !res.total) return code
  }
  return randomRoomCode()
}

function sanitizeName(value) {
  var name = String(value == null ? '' : value).trim().slice(0, 12)
  return name || '诗友'
}

function getInitial(name) {
  var chars = Array.from(String(name || '').trim())
  return chars[0] || '诗'
}

function getRole(room, openid) {
  if (!room || !openid) return ''
  if (room.creatorOpenid === openid) return 'creator'
  if (room.guestOpenid === openid) return 'guest'
  return ''
}

function shuffle(list) {
  for (var i = list.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1))
    var temp = list[i]
    list[i] = list[j]
    list[j] = temp
  }
  return list
}

function buildBattleQuestion(doc) {
  if (!doc || !doc._id || !Array.isArray(doc.shicilist) || !doc.shicilist.length) return null
  var item = doc.shicilist[0] || {}
  var rawAnswer = item.resulttext == null ? '' : String(item.resulttext)
  if (!rawAnswer) return null
  return {
    qid: String(doc._id),
    item: {
      resulttext: rawAnswer,
      selecttext: item.selecttext == null ? '' : String(item.selecttext),
      topictype: Number(item.topictype) || 0,
      itemtype: item.itemtype || '',
      content: item.content == null ? '' : String(item.content),
      imagename: item.imagename || '',
      shiciContent: item.shiciContent == null ? '' : String(item.shiciContent),
      shiciName: item.shiciName || '',
      shiciAuthor: item.shiciAuthor || '',
      chaodai: item.chaodai || ''
    },
    wordlist: doc.wordlist === undefined || doc.wordlist === null ? '' : doc.wordlist,
    answer: rawAnswer.replace('#', '')
  }
}

async function pickQuestions(limit) {
  var picked = []
  var seenIds = {}
  var seenLevels = {}
  var attempts = 0
  while (picked.length < limit && attempts < 6) {
    attempts += 1
    var levels = []
    while (levels.length < 10) {
      var level = Math.floor(Math.random() * MAX_LEVEL) + 1
      if (!seenLevels[level]) {
        seenLevels[level] = true
        levels.push(level)
      }
    }
    var res = await db.collection(QUESTION_COLLECTION).where({
      level: _.in(levels)
    }).limit(levels.length).get()
    var docs = (res && res.data) || []
    for (var i = 0; i < docs.length; i++) {
      var doc = docs[i]
      if (!doc || !doc._id || seenIds[doc._id]) continue
      seenIds[doc._id] = true
      var question = buildBattleQuestion(doc)
      if (question) picked.push(question)
    }
  }
  shuffle(picked)
  return picked.slice(0, limit)
}

async function getRoom(roomId) {
  var res = await db.collection(ROOM_COLLECTION).where({
    _id: roomId
  }).limit(1).get()
  return (res && res.data && res.data[0]) || null
}

function publicRoom(room, openid, includeQuestions) {
  var role = getRole(room, openid)
  var me = role === 'creator' ? room.creator : role === 'guest' ? room.guest : null
  var opponent = role === 'creator' ? room.guest : role === 'guest' ? room.creator : null
  var myResult = role === 'creator' ? room.creatorResult : role === 'guest' ? room.guestResult : null
  var opponentResult = role === 'creator' ? room.guestResult : role === 'guest' ? room.creatorResult : null
  var out = {
    roomId: room._id,
    roomCode: room.roomCode || '',
    status: room.status,
    durationSec: room.durationSec || DURATION_SEC,
    role: role,
    isCreator: role === 'creator',
    me: me || null,
    opponent: opponent || null,
    myResult: myResult || null,
    opponentResult: opponentResult || null,
    winner: room.winner || ''
  }
  if (includeQuestions && room.status === 'playing') {
    out.questions = (room.questions || []).map(function(question) {
      return {
        qid: question.qid,
        item: question.item,
        wordlist: question.wordlist
      }
    })
  }
  return out
}

function decideWinner(creatorResult, guestResult) {
  if (creatorResult.correct !== guestResult.correct) {
    return creatorResult.correct > guestResult.correct ? 'creator' : 'guest'
  }
  if (creatorResult.elapsedMs !== guestResult.elapsedMs) {
    return creatorResult.elapsedMs < guestResult.elapsedMs ? 'creator' : 'guest'
  }
  return 'draw'
}

function normalizeCount(value) {
  var num = Number(value)
  return isFinite(num) && num > 0 ? Math.floor(num) : 0
}

async function recordBattleResult(openid, role, winner) {
  if (!openid) return
  var res = await db.collection('user_info').where({
    _openid: openid
  }).limit(1).get()
  var user = (res && res.data && res.data[0]) || null
  if (!user) return
  var wins = normalizeCount(user.battleWins)
  var losses = normalizeCount(user.battleLosses)
  var draws = normalizeCount(user.battleDraws)
  var total = normalizeCount(user.battleTotal) + 1
  var streak = normalizeCount(user.battleStreak)
  var bestStreak = normalizeCount(user.battleBestStreak)
  var outcome = winner === 'draw' ? 'draw' : (winner === role ? 'win' : 'lose')
  if (outcome === 'win') {
    wins += 1
    streak += 1
    if (streak > bestStreak) bestStreak = streak
  } else if (outcome === 'lose') {
    losses += 1
    streak = 0
  } else {
    draws += 1
    streak = 0
  }
  await db.collection('user_info').doc(user._id).update({
    data: {
      battleWins: wins,
      battleLosses: losses,
      battleDraws: draws,
      battleTotal: total,
      battleStreak: streak,
      battleBestStreak: bestStreak,
      battleUpdatedAt: Date.now()
    }
  })
}

async function applyRoomResults(room) {
  var tasks = [
    recordBattleResult(room.creatorOpenid, 'creator', room.winner),
    recordBattleResult(room.guestOpenid, 'guest', room.winner)
  ]
  await Promise.all(tasks.map(function(task) {
    return task.catch(function(err) {
      console.error('record battle result failed', err)
      return null
    })
  }))
}

async function finalizeRoom(roomId) {
  var fresh = await getRoom(roomId)
  if (!fresh) return null
  if (fresh.status === 'finished' || !fresh.creatorResult || !fresh.guestResult) {
    return fresh
  }
  var winner = decideWinner(fresh.creatorResult, fresh.guestResult)
  var finishedAt = Date.now()
  var updateRes = await db.collection(ROOM_COLLECTION).where({
    _id: roomId,
    status: 'playing'
  }).update({
    data: {
      status: 'finished',
      winner: winner,
      finishedAt: finishedAt
    }
  })
  var updated = updateRes && updateRes.stats ? updateRes.stats.updated : 0
  if (updated > 0) {
    fresh.status = 'finished'
    fresh.winner = winner
    fresh.finishedAt = finishedAt
    await applyRoomResults(fresh)
    return fresh
  }
  return (await getRoom(roomId)) || fresh
}

async function handleCreate(event, openid) {
  var nickName = sanitizeName(event.nickName)
  var player = { nickName: nickName, initial: getInitial(nickName) }
  var roomCode = await generateRoomCode()
  var room = {
    roomCode: roomCode,
    status: 'waiting',
    durationSec: DURATION_SEC,
    creatorOpenid: openid,
    guestOpenid: '',
    creator: player,
    guest: null,
    questions: [],
    creatorResult: null,
    guestResult: null,
    winner: '',
    createdAt: Date.now(),
    startedAt: 0,
    finishedAt: 0
  }
  var addRes = await db.collection(ROOM_COLLECTION).add({ data: room })
  var saved = Object.assign({ _id: addRes._id }, room)
  return ok({ room: publicRoom(saved, openid, false) })
}

async function handleJoin(event, openid) {
  var roomId = normalizeRoomId(event.roomId)
  var roomCode = normalizeRoomCode(event.roomCode)
  if (!roomId && !roomCode) return fail('INVALID_ROOM', '房间号无效')
  var room = null
  if (roomId) {
    room = await getRoom(roomId)
  } else {
    var found = await db.collection(ROOM_COLLECTION).where({
      roomCode: roomCode
    }).orderBy('createdAt', 'desc').limit(1).get()
    room = (found && found.data && found.data[0]) || null
    if (room) roomId = room._id
  }
  if (!room) return fail('ROOM_NOT_FOUND', roomCode ? '房间号不存在，请核对后重试' : '房间不存在或已失效')

  if (room.creatorOpenid === openid) {
    var creatorIncludeQuestions = room.status === 'playing' && !room.creatorResult
    return ok({ room: publicRoom(room, openid, creatorIncludeQuestions) })
  }

  if (room.guestOpenid === openid) {
    var guestIncludeQuestions = room.status === 'playing' && !room.guestResult
    return ok({ room: publicRoom(room, openid, guestIncludeQuestions) })
  }

  if (room.status === 'playing') {
    return fail('ROOM_STARTED', '对战已经开始，无法加入')
  }
  if (room.status === 'finished') {
    return fail('ROOM_FINISHED', '对战已经结束')
  }
  if (room.status !== 'waiting') {
    return fail('ROOM_UNAVAILABLE', '房间状态异常')
  }
  if (room.guestOpenid) {
    return fail('ROOM_FULL', '房间已满')
  }

  var questions = await pickQuestions(QUESTION_COUNT)
  if (questions.length < 5) {
    return fail('QUESTION_EMPTY', '题库暂时无法开局，请稍后再试')
  }

  var nickName = sanitizeName(event.nickName)
  var guest = { nickName: nickName, initial: getInitial(nickName) }
  var startedAt = Date.now()
  var patch = {
    guestOpenid: openid,
    guest: _.set(guest),
    questions: _.set(questions),
    status: 'playing',
    startedAt: startedAt
  }
  var updateRes = await db.collection(ROOM_COLLECTION).where({
    _id: roomId,
    status: 'waiting',
    guestOpenid: ''
  }).update({ data: patch })
  var updated = updateRes && updateRes.stats ? updateRes.stats.updated : 0
  if (updated > 0) {
    var startedRoom = Object.assign({}, room, {
      guestOpenid: openid,
      guest: guest,
      questions: questions,
      status: 'playing',
      startedAt: startedAt
    })
    return ok({ room: publicRoom(startedRoom, openid, true) })
  }
  var fresh = await getRoom(roomId)
  if (!fresh) return fail('ROOM_NOT_FOUND', '房间不存在或已失效')
  if (fresh.guestOpenid === openid) {
    return ok({ room: publicRoom(fresh, openid, fresh.status === 'playing') })
  }
  return fail('ROOM_FULL', '房间已满或对战已开始')
}

async function handlePoll(event, openid) {
  var roomId = normalizeRoomId(event.roomId)
  if (!roomId) return fail('INVALID_ROOM', '房间号无效')
  var room = await getRoom(roomId)
  if (!room) return fail('ROOM_NOT_FOUND', '房间不存在或已失效')
  var role = getRole(room, openid)
  if (!role) return fail('NOT_IN_ROOM', '你不在这个对战中')
  var myResult = role === 'creator' ? room.creatorResult : room.guestResult
  var includeQuestions = room.status === 'playing' && !myResult
  return ok({ room: publicRoom(room, openid, includeQuestions) })
}

function sanitizeAnswers(room, rawAnswers) {
  var questions = Array.isArray(room.questions) ? room.questions : []
  var answerMap = {}
  for (var i = 0; i < questions.length; i++) {
    var question = questions[i] || {}
    if (question.qid) answerMap[String(question.qid)] = String(question.answer == null ? '' : question.answer)
  }
  var list = Array.isArray(rawAnswers) ? rawAnswers : []
  var seen = {}
  var correct = 0
  for (var j = 0; j < list.length; j++) {
    var record = list[j] || {}
    var qid = record.qid == null ? '' : String(record.qid)
    if (!qid || seen[qid] || !Object.prototype.hasOwnProperty.call(answerMap, qid)) continue
    seen[qid] = true
    var answer = record.answer == null ? '' : String(record.answer).slice(0, 200)
    if (answer === answerMap[qid]) correct += 1
  }
  return Math.min(correct, questions.length)
}

async function handleSubmit(event, openid) {
  var roomId = normalizeRoomId(event.roomId)
  if (!roomId) return fail('INVALID_ROOM', '房间号无效')
  var room = await getRoom(roomId)
  if (!room) return fail('ROOM_NOT_FOUND', '房间不存在或已失效')
  var role = getRole(room, openid)
  if (!role) return fail('NOT_IN_ROOM', '你不在这个对战中')

  var resultKey = role === 'creator' ? 'creatorResult' : 'guestResult'
  if (room.status === 'finished' || room[resultKey]) {
    return ok({ room: publicRoom(room, openid, false) })
  }
  if (room.status !== 'playing') {
    return fail('ROOM_NOT_PLAYING', '对战尚未开始或已经结束')
  }

  var correct = sanitizeAnswers(room, event.answers)
  var durationMs = (Number(room.durationSec) || DURATION_SEC) * 1000
  var elapsed = Number(event.elapsedMs)
  if (!isFinite(elapsed) || elapsed < 0) elapsed = correct > 0 ? 0 : durationMs
  if (elapsed > durationMs) elapsed = durationMs
  var result = {
    correct: correct,
    elapsedMs: Math.round(elapsed),
    submittedAt: Date.now()
  }
  var updateData = {}
  updateData[resultKey] = _.set(result)
  await db.collection(ROOM_COLLECTION).doc(roomId).update({ data: updateData })

  var fresh = await finalizeRoom(roomId)
  if (!fresh) return fail('ROOM_NOT_FOUND', '房间不存在或已失效')
  var myResult = role === 'creator' ? fresh.creatorResult : fresh.guestResult
  var includeQuestions = fresh.status === 'playing' && !myResult
  return ok({ room: publicRoom(fresh, openid, includeQuestions) })
}

const ACTION_HANDLERS = {
  create: handleCreate,
  join: handleJoin,
  poll: handlePoll,
  submit: handleSubmit
}

exports.main = async (event, context) => {
  const wxContext = cloud.getWXContext()
  // 环境共享跨账号调用时 OPENID 为空，调用方用户身份在 FROM_OPENID
  const openid = wxContext.FROM_OPENID || wxContext.OPENID || ''
  if (!openid) {
    return fail('NO_OPENID', '无法识别用户身份，请稍后重试')
  }
  const action = event && event.action
  const handler = ACTION_HANDLERS[action]
  if (!handler) {
    return fail('INVALID_ACTION', '未知操作')
  }
  try {
    return await withRoomCollection(function() {
      return handler(event || {}, openid)
    })
  } catch (err) {
    console.error('battle cloud function error', action, err)
    return fail('SERVER_ERROR', '对战服务暂时不可用，请稍后重试')
  }
}
