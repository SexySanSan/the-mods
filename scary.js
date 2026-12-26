// Now and then, say something in the call in a really scary voice.
// The clips in sounds/ were made ahead of time: Piper's public domain LJSpeech
// voice, pitched down, layered and echoed with ffmpeg (see make-voices.sh).
const fs = require("fs");
const path = require("path");
const { createAudioResource, StreamType } = require("@discordjs/voice");
const { play } = require("./player");

// It speaks at a random moment in this range.
const MIN_MS = 5 * 60000;
const MAX_MS = 20 * 60000;

const folder = path.join(__dirname, "sounds");
const clips = fs.readdirSync(folder).map(file => path.join(folder, file));

// Say a random line, unless the song or another line is playing.
function sayScary(connection, interrupt) {
  const clip = clips[Math.floor(Math.random() * clips.length)];
  play(connection, () => createAudioResource(fs.createReadStream(clip), { inputType: StreamType.OggOpus }), interrupt);
}

// Wait a random while, speak, and start waiting again.
function haunt(connections) {
  setTimeout(() => {
    connections().forEach(connection => sayScary(connection));
    haunt(connections);
  }, MIN_MS + Math.random() * (MAX_MS - MIN_MS));
}

module.exports = { haunt, sayScary };
