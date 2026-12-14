// AG Arcade runs without the optional soundtrack.
var AudioEngine = {
  init: function () {},
  isAudioContextRunning: function () { return true; },
  loadAudioFile: function () {},
  playBackgroundMusic: function () {},
  playEventMusic: function () {},
  playSound: function () {},
  setBackgroundMusicVolume: function () {},
  setMasterVolume: function () {},
  stopEventMusic: function () {},
  tryResumingAudioContext: function () {}
};
