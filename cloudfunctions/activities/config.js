// 订阅消息模板配置（与 miniprogram/common-js/cloudConfig.js 保持一致）
module.exports = {
  // 正式版用 formal；体验版/开发版测试可临时改为 trial / developer
  miniprogramState: 'formal',
  templates: {
    progress: '9pBjK8fdwRqcjTXBvgL7ueMpQnSiq_xvw8caYB08hTg',
    cancel: 'GpsR26bk9DN8Z_oEQB2X0XiWtQRLj56oXaAKyqFDVjc'
  },
  // 活动类型白名单（结构化枚举，服务端校验）：新增 / 改名需同步客户端 common-js/activityTypes.js
  activityTypes: ['pickup', 'friendly', 'match', 'training', 'coaching', 'other'],
  // 活动类型中文名（订阅消息 thing1 拼接用），与 activityTypes 顺序一一对应
  activityTypeLabels: {
    pickup: '约球',
    friendly: '友谊赛',
    match: '正式比赛',
    training: '队内训练',
    coaching: '教学培训',
    other: '其他'
  }
};
