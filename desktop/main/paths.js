const { app } = require('electron');
const { mkdirSync } = require('fs');
const path = require('path');

function folder(...parts) {
  const place = path.join(app.getPath('userData'), ...parts);
  mkdirSync(place, { recursive: true });
  return place;
}

/** The bundle of the app, made by `npm run bundle`. */
const page = path.join(__dirname, '..', 'app');

module.exports = { folder, page };
