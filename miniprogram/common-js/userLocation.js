// 用户当前位置：优先实时模糊定位，失败则回退上次成功定位 / 首个常用位置 / 默认坐标
const LAST_KEY = 'footballer_last_coordinate';
const DEFAULT_COORDINATE = { longitude: 108.95000, latitude: 34.26667 };

function isValid(coord) {
  if (!coord) return false;
  var lng = Number(coord.longitude);
  var lat = Number(coord.latitude);
  if (isNaN(lng) || isNaN(lat)) return false;
  if (lng === 0 && lat === 0) return false;
  return lng >= -180 && lng <= 180 && lat >= -90 && lat <= 90;
}

function getLastCoordinate() {
  try {
    var saved = wx.getStorageSync(LAST_KEY);
    if (isValid(saved)) {
      return { longitude: Number(saved.longitude), latitude: Number(saved.latitude) };
    }
  } catch (e) {}
  return null;
}

function saveCoordinate(coord) {
  if (!isValid(coord)) return null;
  var normalized = { longitude: Number(coord.longitude), latitude: Number(coord.latitude) };
  try {
    wx.setStorageSync(LAST_KEY, normalized);
  } catch (e) {}
  return normalized;
}

function getSavedVenueCoordinate() {
  var app = getApp();
  var key = (app && app.globalData && app.globalData.locationsKey) || 'footballer_locations';
  try {
    var locations = wx.getStorageSync(key) || [];
    for (var i = 0; i < locations.length; i++) {
      var loc = locations[i] && locations[i].location;
      if (isValid(loc)) {
        return { longitude: Number(loc.longitude), latitude: Number(loc.latitude) };
      }
    }
  } catch (e) {}
  return null;
}

function getFallbackCoordinate() {
  return getLastCoordinate() || getSavedVenueCoordinate() || {
    longitude: DEFAULT_COORDINATE.longitude,
    latitude: DEFAULT_COORDINATE.latitude
  };
}

// 返回 { coordinate, source }，source: gps / last / venue / default
function resolveCurrentCoordinate() {
  return new Promise(function (resolve) {
    if (!wx.getFuzzyLocation) {
      resolve({ coordinate: getFallbackCoordinate(), source: 'fallback' });
      return;
    }
    wx.getFuzzyLocation({
      success: function (res) {
        if (isValid(res)) {
          resolve({ coordinate: saveCoordinate(res), source: 'gps' });
        } else {
          resolve({ coordinate: getFallbackCoordinate(), source: 'fallback' });
        }
      },
      fail: function () {
        var coord = getLastCoordinate();
        if (coord) {
          resolve({ coordinate: coord, source: 'last' });
          return;
        }
        coord = getSavedVenueCoordinate();
        resolve({
          coordinate: coord || getFallbackCoordinate(),
          source: coord ? 'venue' : 'default'
        });
      }
    });
  });
}

module.exports = {
  DEFAULT_COORDINATE: DEFAULT_COORDINATE,
  isValid: isValid,
  getLastCoordinate: getLastCoordinate,
  saveCoordinate: saveCoordinate,
  getFallbackCoordinate: getFallbackCoordinate,
  resolveCurrentCoordinate: resolveCurrentCoordinate
};
