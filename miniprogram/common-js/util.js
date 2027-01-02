// util.js

//删除左右两端的空格
function trim(str) { 
  return str.replace(/(^\s*)|(\s*$)/g, "");
}
// 活动三态：报名中 / 进行中 / 已结束；expired 表示不可再报名或编辑（开球后即为 true）
function getActivityStatus(activity, now) {
  var start = Number(activity && activity.time) || 0;
  var duration = parseInt((activity && activity.duration) || 120, 10);
  if (!Number.isFinite(duration) || duration <= 0) duration = 120;
  var current = now || Date.now();
  var end = start + duration * 60 * 1000;
  if (current < start) {
    return { code: 'upcoming', expired: false, inProgress: false, statusText: '报名中' };
  }
  if (current < end) {
    return { code: 'ongoing', expired: true, inProgress: true, statusText: '进行中' };
  }
  return { code: 'ended', expired: true, inProgress: false, statusText: '已结束' };
}

// 活动主题等文本的展示截断：换行转空格，最多 max 个字/字符，超出以 … 结尾
function shortSubject(value, max) {
  var limit = max || 20;
  var str = String(value === undefined || value === null ? '' : value)
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  var chars = Array.from(str);
  if (chars.length <= limit) return str;
  return chars.slice(0, limit).join('') + '…';
}

// 报名进度状态色：红（人数严重不足）→ 橙 → 微信绿（接近满员）
// 红色只在极低比例出现，避免整条进度条显得警示；色值随报名率平滑过渡。
var PROGRESS_COLOR_STOPS = [
  { at: 0, rgb: [250, 81, 81] },
  { at: 12, rgb: [255, 143, 31] },
  { at: 30, rgb: [255, 178, 45] },
  { at: 48, rgb: [79, 195, 128] },
  { at: 72, rgb: [7, 193, 96] }
];

function getProgressColor(percent) {
  var p = Math.max(0, Math.min(100, Number(percent) || 0));
  for (var i = 0; i < PROGRESS_COLOR_STOPS.length - 1; i++) {
    if (p <= PROGRESS_COLOR_STOPS[i + 1].at) {
      var from = PROGRESS_COLOR_STOPS[i];
      var to = PROGRESS_COLOR_STOPS[i + 1];
      var ratio = (p - from.at) / (to.at - from.at);
      return '#' + from.rgb.map(function (channel, index) {
        var value = Math.round(channel + (to.rgb[index] - channel) * ratio);
        return ('0' + Math.max(0, Math.min(255, value)).toString(16)).slice(-2);
      }).join('').toUpperCase();
    }
  }
  return '#07C160';
}

// 场地展示名：主场地 + 可选球场细分（如「奥体中心 · 3号场」）
function venueText(location) {
  var loc = location || {};
  var name = String(loc.name || '').trim();
  var court = String(loc.court || '').trim();
  if (!name) return court;
  return court ? name + ' · ' + court : name;
}

// 活动标题：取消自由主题后统一用场地名作标题（未选场地为「待定场地」）
function activityTitle(activity) {
  return venueText(activity && activity.location) || '待定场地';
}

function showToast(content) {
  wx.showToast({
    icon: 'none',
    title: content,
  });
}

function formatDate(date, fmt) {
  // 获取年份
  if (/(y+)/.test(fmt)) {
    fmt = fmt.replace(
      RegExp.$1,  //匹配到的结果yyyy，替换成后面的内容
      (date.getFullYear() + "").substr(4 - RegExp.$1.length) //(date.getFullYear() + "") 2019 + + "" 表示将数字转换成字符串
      //substr表示截取几位，假如传过来的是两位yy，就将2019截取4-2位成了19
    );
  }
  let o = {
    "M+": date.getMonth() + 1,
    "d+": date.getDate(),
    "h+": date.getHours(),
    "m+": date.getMinutes(),
    "s+": date.getSeconds()
  };
  for (let k in o) {
    if (new RegExp(`(${k})`).test(fmt)) {
      let str = o[k] + "";
      fmt = fmt.replace(
        RegExp.$1,
        RegExp.$1.length === 1 ? str : padLeftZero(str)
      );
    }
  }
  return fmt;
}

//小时分钟秒不足两位的话用00补位，然后str.length
function padLeftZero(str) { 
  //假如是04：0004 截取两位 04
  //假如是4：004 截取一位：04
  return ("00" + str).substr(str.length);
}

module.exports = {
  trim: trim,
  getActivityStatus: getActivityStatus,
  shortSubject: shortSubject,
  getProgressColor: getProgressColor,
  venueText: venueText,
  activityTitle: activityTitle,
  showToast: showToast,
  formatDate: formatDate
}