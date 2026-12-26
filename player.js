// One audio player per call, shared by everything the bot plays.
const {
  createAudioPlayer,
  AudioPlayerStatus,
  VoiceConnectionStatus
} = require("@discordjs/voice");

const players = new WeakMap();

// Play something, unless this connection is already playing. With interrupt,
// cut off whatever is playing instead.
function play(connection, createResource, interrupt = false) {
  let player = players.get(connection);
  if (!player) {
    player = createAudioPlayer();
    player.on("error", error => console.error("Could not play audio:", error.message));
    connection.subscribe(player);
    connection.once(VoiceConnectionStatus.Destroyed, () => player.stop(true));
    players.set(connection, player);
  }
  if (!interrupt && player.state.status !== AudioPlayerStatus.Idle) return;

  player.play(createResource());
}

module.exports = { play };
