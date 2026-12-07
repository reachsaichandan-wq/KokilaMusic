// Android draws a grey scrim behind the 3-button navigation bar unless the theme opts out.
// React Native already makes the bar transparent (edge-to-edge); this turns the scrim off so the
// app's own background shows through, as it does with gesture navigation.
const { withAndroidStyles, AndroidConfig } = require('expo/config-plugins');

module.exports = function withTransparentNavBar(config) {
  return withAndroidStyles(config, (cfg) => {
    const theme = AndroidConfig.Styles.getAppThemeGroup();
    for (const [name, value] of [
      ['android:enforceNavigationBarContrast', 'false'],
      ['android:enforceStatusBarContrast', 'false'],
    ]) {
      cfg.modResults = AndroidConfig.Styles.assignStylesValue(cfg.modResults, { add: true, parent: theme, name, value, targetApi: '29' });
    }
    return cfg;
  });
};
