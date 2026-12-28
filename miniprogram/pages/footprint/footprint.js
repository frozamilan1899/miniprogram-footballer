const cloudActivities = require('../../common-js/cloudActivities.js');
const localSettings = require('../../common-js/localSettings.js');

Page({
  data: {
    stats: {
      totalJoined: 0,
      yearJoined: 0,
      totalLeave: 0,
      venueCount: 0,
      hosted: 0
    },
    activityStats: {
      published: 0,
      signUps: 0,
      leaves: 0,
      expired: 0
    },
    records: [],
    visibleRecords: [],
    showAllRecords: false,
    hasMoreRecords: false,
    showPoster: false,
    posterPath: ''
  },

  onShow: function () {
    this.loadFootprint();
    this.refreshActivityStats();
  },

  refreshActivityStats: function () {
    var that = this;
    cloudActivities.syncToCache().then(function () {
      that.setData({ activityStats: localSettings.getActivityStats() });
    }).catch(function () {
      that.setData({ activityStats: localSettings.getActivityStats() });
    });
  },

  onPullDownRefresh: function () {
    var that = this;
    this.loadFootprint().then(function () {
      wx.stopPullDownRefresh();
    });
  },

  loadFootprint: function () {
    var that = this;
    // 首次进入时把现存活动中的个人参与历史迁移到 footprints 集合，仅执行一次
    var prepare = wx.getStorageSync('footballer_footprint_backfilled')
      ? Promise.resolve()
      : cloudActivities.backfillFootprints().then(function () {
          wx.setStorageSync('footballer_footprint_backfilled', true);
        }).catch(function () {});
    return prepare.then(function () {
      return cloudActivities.myFootprint();
    }).then(function (data) {
      var records = (data && data.records) ? data.records : [];
      records.forEach(function (item) {
        var showTime = String(item.showTime || '');
        item.dateText = showTime.length >= 10 ? showTime.slice(5, 10) : '';
      });
      const showAll = that.data.showAllRecords;
      that.setData({
        stats: {
          totalJoined: (data && data.totalJoined) || 0,
          yearJoined: (data && data.yearJoined) || 0,
          totalLeave: (data && data.totalLeave) || 0,
          venueCount: (data && data.venueCount) || 0,
          hosted: (data && data.hosted) || 0
        },
        records: records,
        visibleRecords: showAll ? records : records.slice(0, 5),
        hasMoreRecords: records.length > 5
      });
    }).catch(function (err) {
      wx.showToast({ title: (err && err.message) || '加载失败', icon: 'none' });
    });
  },

  toggleRecords: function () {
    const showAll = !this.data.showAllRecords;
    this.setData({
      showAllRecords: showAll,
      visibleRecords: showAll ? this.data.records : this.data.records.slice(0, 5)
    });
  },

  previewPoster: function () {
    var that = this;
    var stats = this.data.stats;
    var year = new Date().getFullYear();
    wx.createSelectorQuery().in(this).select('#footprintPoster').fields({ node: true, size: true }).exec(function (res) {
      if (!res || !res[0] || !res[0].node) {
        wx.showToast({ title: '海报生成失败', icon: 'none' });
        return;
      }
      var canvas = res[0].node;
      var ctx = canvas.getContext('2d');
      var dpr = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()).pixelRatio || 2;
      var w = 600;
      var h = 750;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.scale(dpr, dpr);

      // 白底与绿色顶条
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#07C160';
      ctx.fillRect(0, 0, w, 130);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 34px sans-serif';
      ctx.fillText('我的 ' + year + ' 足球足迹', 48, 62);
      ctx.font = '22px sans-serif';
      ctx.fillText('咱们球场见', 48, 100);

      // 主数字
      ctx.fillStyle = '#07C160';
      ctx.font = 'bold 110px sans-serif';
      ctx.fillText(String(stats.totalJoined), 48, 270);
      ctx.fillStyle = '#191919';
      ctx.font = '26px sans-serif';
      ctx.fillText('场参赛记录', 48, 320);

      // 明细
      ctx.fillStyle = '#E5E5E5';
      ctx.fillRect(48, 370, 504, 2);
      ctx.fillStyle = '#888888';
      ctx.font = '24px sans-serif';
      ctx.fillText(stats.yearJoined + ' 场今年球局 · ' + stats.venueCount + ' 个球场', 48, 420);

      wx.canvasToTempFilePath({
        canvas: canvas,
        success: function (fileRes) {
          that.setData({
            posterPath: fileRes.tempFilePath,
            showPoster: true
          });
        },
        fail: function () {
          wx.showToast({ title: '海报生成失败', icon: 'none' });
        }
      });
    });
  },

  savePoster: function () {
    var that = this;
    var posterPath = this.data.posterPath;
    if (!posterPath) return;
    wx.saveImageToPhotosAlbum({
      filePath: posterPath,
      success: function () {
        that.setData({ showPoster: false });
        wx.showToast({ title: '海报已保存到相册', icon: 'success' });
      },
      fail: function (err) {
        if (err && err.errMsg && err.errMsg.indexOf('auth deny') !== -1) {
          wx.showModal({
            title: '需要相册权限',
            content: '请在系统设置中允许保存到相册后重试',
            confirmText: '去设置',
            success: function (r) {
              if (r.confirm) wx.openSetting();
            }
          });
        } else {
          wx.showToast({ title: '保存失败', icon: 'none' });
        }
      }
    });
  },

  closePoster: function () {
    this.setData({ showPoster: false });
  },

  noop: function () {}
});
