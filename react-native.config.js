// Chromecast is Android only (iOS uses AirPlay): keep the Cast library out of the iOS build.
module.exports = {
  dependencies: {
    'react-native-google-cast': { platforms: { ios: null } },
  },
};
