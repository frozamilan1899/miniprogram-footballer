// 转发活动分享载荷编解码：本地单机版用 URL 快照承载只读信息，接云后优先按 id 读云端
const util = require('./util.js');

function clamp(value, max) {
  var str = String(value === undefined || value === null ? '' : value);
  return str.length > max ? str.slice(0, max) : str;
}

function singleLine(value) {
  return String(value === undefined || value === null ? '' : value).replace(/[\r\n]+/g, ' ').trim();
}

// 场地名按长度截断后可能把「 · 细分」中的细分切掉，留下悬空的「 · 」；
// 分享标题里这个尾巴会紧贴「｜」，看起来像多了一个分隔符，截断后统一清掉
function cleanVenueTail(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/[\s·]+$/, '')
    .trim();
}

function buildShareQuery(activity, note) {
  var parts = [];
  function add(key, value) {
    if (value === undefined || value === null || value === '') return;
    parts.push(key + '=' + encodeURIComponent(String(value)));
  }
  var location = activity.location || {};
  add('id', activity._id);
  add('s', clamp(singleLine(activity.subject), 30));
  add('t', activity.time);
  add('d', clamp(activity.duration, 8));
  add('n', cleanVenueTail(clamp(util.venueText(location), 20)));
  add('a', clamp(location.address, 30));
  add('c', (activity.signUpList || []).length);
  add('e', activity.expectedCount || 0);
  add('r', clamp(note, 20));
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
  var subject = singleLine(read('s'));
  var time = Number(read('t'));
  if (!subject || !time || isNaN(time)) {
    return null;
  }
  return {
    id: read('id'),
    subject: subject,
    time: time,
    duration: read('d') || '120',
    locationName: read('n') || '待定场地',
    locationAddress: read('a'),
    signUpCount: Math.max(0, parseInt(read('c'), 10) || 0),
    expectedCount: Math.max(0, parseInt(read('e'), 10) || 0),
    note: read('r')
  };
}

function buildShareTitle(activity) {
  var subject = util.shortSubject(activity.subject || '足球活动', 20);
  var showTime = String(activity.showTime || '');
  var timePart = showTime.length >= 16 ? showTime.slice(5, 16) : showTime;
  var place = cleanVenueTail(clamp(util.venueText(activity.location), 12));
  var tail = [timePart, place].filter(Boolean).join(' · ');
  return (tail ? tail + '｜' : '') + subject;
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
  formatTime: formatTime
};
