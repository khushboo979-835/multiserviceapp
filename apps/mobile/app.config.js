const { expo: fallbackExpo } = require("./app.json");

module.exports = ({ config } = {}) => {
  const baseConfig = config && config.name ? config : fallbackExpo;
  const android = { ...(baseConfig.android || {}) };
  const googleMapsKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY;

  if (googleMapsKey) {
    android.config = {
      ...(android.config || {}),
      googleMaps: { apiKey: googleMapsKey },
    };
  }

  return {
    ...baseConfig,
    android,
  };
};
