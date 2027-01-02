// 活动类型：结构化枚举（单选）。服务端白名单见 cloudfunctions/activities/config.js，
// 两处需保持一致；新增 / 改名只改枚举与云函数白名单，不改数据结构。
const ACTIVITY_TYPES = [
  { value: 'pickup', label: '约球' },
  { value: 'friendly', label: '友谊赛' },
  { value: 'match', label: '正式比赛' },
  { value: 'training', label: '队内训练' },
  { value: 'coaching', label: '教学培训' },
  { value: 'other', label: '其他' }
];
const DEFAULT_TYPE = 'pickup';

function labelOf(value) {
  var key = String(value === undefined || value === null ? '' : value);
  for (var i = 0; i < ACTIVITY_TYPES.length; i++) {
    if (ACTIVITY_TYPES[i].value === key) return ACTIVITY_TYPES[i].label;
  }
  return '';
}

function normalize(value) {
  return labelOf(value) ? String(value) : '';
}

function options() {
  return ACTIVITY_TYPES.map(function (item) {
    return { value: item.value, label: item.label };
  });
}

module.exports = {
  DEFAULT_TYPE: DEFAULT_TYPE,
  labelOf: labelOf,
  normalize: normalize,
  options: options
};
