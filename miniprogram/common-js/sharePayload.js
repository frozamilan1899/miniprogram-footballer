// 转发活动分享载荷编解码：本地单机版用 URL 快照承载只读信息，接云后优先按 id 读云端
const util = require('./util.js');
const activityTypes = require('./activityTypes.js');

// 按字符（码点）截断：与云端 sliceChars 口径一致，避免含 emoji 的场地名/地址被切碎代理对
function clamp(value, max) {
  var chars = Array.from(String(value === undefined || value === null ? '' : value));
  return chars.length > max ? chars.slice(0, max).join('') : chars.join('');
}

// 场地名按长度截断后可能把「 · 细分」中的细分切掉，留下悬空的「 · 」；
// 分享标题里这个尾巴会紧贴「｜」，看起来像多了一个分隔符，截断后统一清掉
function cleanVenueTail(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/[\s·]+$/, '')
    .trim();
}

// lite：链接只带活动 id 与结构化字段（不再携带主题 / 发起人备注自由文本）
function buildShareQuery(activity) {
  var parts = [];
  function add(key, value) {
    if (value === undefined || value === null || value === '') return;
    parts.push(key + '=' + encodeURIComponent(String(value)));
  }
  var location = activity.location || {};
  add('id', activity._id);
  add('t', activity.time);
  add('d', clamp(activity.duration, 8));
  add('n', cleanVenueTail(clamp(util.venueText(location), 20)));
  add('a', clamp(location.address, 30));
  add('ty', activity.activityType);
  add('c', (activity.signUpList || []).length);
  add('e', activity.expectedCount || 0);
  return parts.join('&');
}

function parseShareQuery(options) {
  var opts = options || {};
  function read(key) {
    var raw = opts[key];
    if (raw === undefined || raw === null || raw === '') return '';
    try {
      return decodeURIComponent(String(raw));
    } catch (e) {
      return String(raw);
    }
  }
  // 兼容旧版链接（带 s / r 等旧参数，忽略即可）与 lite 链接（无 s）
  var time = Number(read('t'));
  if (!time || isNaN(time)) {
    return null;
  }
  return {
    id: read('id'),
    time: time,
    duration: read('d') || '120',
    locationName: read('n') || '待定场地',
    locationAddress: read('a'),
    activityType: read('ty') || '',
    signUpCount: Math.max(0, parseInt(read('c'), 10) || 0),
    expectedCount: Math.max(0, parseInt(read('e'), 10) || 0)
  };
}

// 分享标题：固定文案 + 结构化活动类型，不带任何用户自定义文本。
// 模板「足球活动邀请 · {活动类型} · M月D日 HH:mm」；旧活动无类型 / 类型非法时退化为
// 「足球活动邀请 · M月D日 HH:mm」，不出现多余分隔符。
function buildShareTitle(activity) {
  var time = Number(activity && activity.time) || 0;
  var typeLabel = activityTypes.labelOf(activity && activity.activityType);
  var head = typeLabel ? ('足球活动邀请 · ' + typeLabel) : '足球活动邀请';
  if (!time) return head;
  var date = new Date(time);
  function pad(n) { return n < 10 ? '0' + n : String(n); }
  return head + ' · ' + (date.getMonth() + 1) + '月' + date.getDate() + '日 ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
}

// 按活动时长推算时间区间（如 18:00 - 20:00），与首页卡片口径一致；缺省时长按 120 分钟
function formatTimeRange(time, duration) {
  var start = Number(time) || 0;
  if (!start) return '';
  var minutes = parseInt(duration, 10);
  if (!Number.isFinite(minutes) || minutes <= 0) minutes = 120;
  var pad = function (n) { return n < 10 ? '0' + n : String(n); };
  var startDate = new Date(start);
  var endDate = new Date(start + minutes * 60 * 1000);
  return pad(startDate.getHours()) + ':' + pad(startDate.getMinutes()) +
    ' - ' + pad(endDate.getHours()) + ':' + pad(endDate.getMinutes());
}

function formatTime(time) {
  var d = new Date(time);
  function pad(n) {
    return n < 10 ? '0' + n : String(n);
  }
  var dateStr = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  var clock = pad(d.getHours()) + ':' + pad(d.getMinutes());
  var weekNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  return {
    dateBadge: pad(d.getMonth() + 1) + '/' + pad(d.getDate()),
    monthText: (d.getMonth() + 1) + '月',
    dayText: d.getDate() + '日',
    weekDay: weekNames[d.getDay()],
    shortTime: clock,
    showTime: dateStr + ' ' + clock
  };
}

module.exports = {
  buildShareQuery: buildShareQuery,
  parseShareQuery: parseShareQuery,
  buildShareTitle: buildShareTitle,
  formatTime: formatTime,
  formatTimeRange: formatTimeRange
};
