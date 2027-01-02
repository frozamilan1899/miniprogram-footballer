var cloudActivities = require('../../common-js/cloudActivities.js');
var util = require('../../common-js/util.js');
var userLocation = require('../../common-js/userLocation.js');

var DISTANCE_OPTIONS = [
  { text: '全部距离', value: 0 },
  { text: '1km以内', value: 1 },
  { text: '5km以内', value: 5 },
  { text: '10km以内', value: 10 },
  { text: '50km以内', value: 50 }
];
var PICK_KEY = 'footballer_venue_pick';

Page({
  data: {
    keyword: '',
    distanceLabel: '5km以内',
    distanceValue: 5,
    venues: [],
    dataLoaded: false,
    loading: true,
    loadError: false,
    hasMore: false,
    locationReady: false,
    currentCoordinate: userLocation.getFallbackCoordinate(),
    requestSeq: 0,
    // 场地详情弹层
    showDetail: false,
    detailVenue: null,
    detailMarkers: []
  },

  onLoad: function () {
    this.data.locationReady = false;
    this.getCurrentCoordinate(this);
  },

  onUnload: function () {
    this.data.venues = [];
    this.data.dataLoaded = false;
    this.data.showDetail = false;
    this.data.detailVenue = null;
  },

  onPullDownRefresh: function () {
    if (!this.data.locationReady) {
      this.getCurrentCoordinate(this);
      return;
    }
    this.loadVenues(0, true);
  },

  onReachBottom: function () {
    if (this.data.loading || !this.data.hasMore) return;
    this.loadVenues(this.data.venues.length, false);
  },

  onRetry: function () {
    if (this.data.loading) return;
    this.loadVenues(0, true);
  },

  getCurrentCoordinate: function (_this) {
    userLocation.resolveCurrentCoordinate().then(function (result) {
      _this.data.currentCoordinate.longitude = result.coordinate.longitude;
      _this.data.currentCoordinate.latitude = result.coordinate.latitude;
      _this.data.locationReady = true;
      if (result.source === 'last') {
        util.showToast('定位失败，已按上次位置筛选');
      } else if (result.source === 'venue') {
        util.showToast('定位失败，已按常用位置估算距离');
      } else if (result.source === 'default') {
        util.showToast('定位失败且无常用位置，距离仅供参考');
      } else if (result.source === 'fallback') {
        util.showToast('定位不可用，已按上次位置筛选');
      }
      _this.loadVenues(0, true);
    });
  },

  onKeywordInput: function (e) {
    this.setData({ keyword: (e && e.detail && e.detail.value !== undefined) ? e.detail.value : '' });
  },

  onSearchConfirm: function () {
    if (!this.data.locationReady) return;
    this.loadVenues(0, true);
  },

  onDistanceTap: function () {
    var that = this;
    wx.showActionSheet({
      itemList: DISTANCE_OPTIONS.map(function (o) { return o.text; }),
      success: function (res) {
        var picked = DISTANCE_OPTIONS[res.tapIndex];
        if (!picked || picked.value === that.data.distanceValue) return;
        that.setData({ distanceValue: picked.value, distanceLabel: picked.text });
        if (that.data.locationReady) that.loadVenues(0, true);
      },
      fail: function () {}
    });
  },

  loadVenues: function (skip, replace) {
    var that = this;
    if (!replace && that.data.loading) return Promise.resolve();
    var seq = ++that.data.requestSeq;
    if (replace) that.setData({ loading: true, loadError: false });
    var coord = that.data.currentCoordinate;
    return cloudActivities.venueSearch({
      skip: skip || 0,
      limit: 20,
      lat: coord.latitude,
      lng: coord.longitude,
      distance: that.data.distanceValue,
      keyword: that.data.keyword
    }).then(function (res) {
      if (seq !== that.data.requestSeq) return;
      var items = (res && res.items) || [];
      items.forEach(function (v) {
        v.distanceText = (v.distToLoc || '0') + ' km';
      });
      var merged = replace ? items : (that.data.venues || []).concat(items);
      that.data.venues = merged;
      that.setData({
        venues: merged,
        hasMore: !!(res && res.hasMore),
        dataLoaded: true,
        loading: false,
        loadError: false
      });
      wx.stopPullDownRefresh();
    }).catch(function (err) {
      if (seq !== that.data.requestSeq) return;
      console.warn('load venues failed:', err);
      var hasExisting = (that.data.venues || []).length > 0;
      if (replace && !hasExisting) {
        that.data.venues = [];
        that.setData({ venues: [], hasMore: false, dataLoaded: true, loading: false, loadError: true });
        wx.showToast({ title: '加载失败', icon: 'none' });
      } else {
        that.setData({ loading: false });
        wx.showToast({ title: replace ? '刷新失败' : '加载失败', icon: 'none' });
      }
      wx.stopPullDownRefresh();
    });
  },

  onVenueTap: function (e) {
    var index = parseInt(e.currentTarget.dataset.index, 10);
    var venue = (this.data.venues || [])[index];
    if (!venue) return;
    this.setData({
      showDetail: true,
      detailVenue: venue,
      detailMarkers: [{
        id: 0,
        latitude: Number(venue.latitude) || 0,
        longitude: Number(venue.longitude) || 0,
        iconPath: '../../images/marker_01.png',
        width: 28,
        height: 28
      }]
    });
  },

  closeDetail: function () {
    this.setData({ showDetail: false, detailVenue: null, detailMarkers: [] });
  },

  onNavigateHere: function () {
    var v = this.data.detailVenue;
    if (!v) return;
    wx.openLocation({
      latitude: Number(v.latitude) || 0,
      longitude: Number(v.longitude) || 0,
      name: v.name || '',
      address: v.address || ''
    });
  },

  onCreateHere: function () {
    var v = this.data.detailVenue;
    if (!v) return;
    try {
      wx.setStorageSync(PICK_KEY, {
        location: {
          longitude: Number(v.longitude) || 0,
          latitude: Number(v.latitude) || 0,
          name: String(v.name || '').trim().slice(0, 40),
          court: '',
          address: String(v.address || '').trim().slice(0, 80)
        }
      });
    } catch (err) {
      console.warn('save venue pick failed:', err);
    }
    this.setData({ showDetail: false, detailVenue: null, detailMarkers: [] });
    wx.navigateTo({ url: '/pages/editActivity/editActivity?venue=1' });
  },

  toCreatePage: function () {
    wx.navigateTo({ url: '/pages/editActivity/editActivity' });
  }
});
