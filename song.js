// Play Hava Nagila quietly into the call. The tune is traditional, and it's
// synthesised here so there's no recording to ship or license.
const { Readable } = require("stream");
const {
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  StreamType,
  VoiceConnectionStatus
} = require("@discordjs/voice");

// Share of full volume. Low, so people can talk over it.
const VOLUME = 0.06;
const BEAT_SECONDS = 0.46;
const RATE = 48000;
// How long it plays, getting quieter the whole way.
const SECONDS = 10;

const PITCH = { C: 261.63, D: 293.66, E: 329.63, F: 349.23, "G#": 415.3, A: 440, B: 493.88, "C'": 523.25, "D'": 587.33 };

// "note:beats", one phrase per line.
const phrase = text => text.trim().split(/\s+/);

const VERSE = phrase(`
  E:1 E:1 G#:.75 F:.25 E:1
  G#:1 G#:1 B:.75 A:.25 G#:1
  A:1 A:1 C':.75 B:.25 A:1
`);
const NERANENA = phrase(`
  G#:1 G#:.5 F:.5 E:.5 E:.5 E:1
  F:1 F:.5 E:.5 D:.5 D:.5 D:1
  D:.75 F:.25 E:.5 D:.5 G#:.5 F:.5 E:2
`);
const URU = phrase(`
  A:2 A:2
  A:.5 A:.5 C':.5 B:.5 A:.5 C':.5 B:1
  B:.5 B:.5 D':.5 C':.5 B:.5 D':.5 C':1
  C':.5 C':.5 E:.5 E:.5 A:.5 B:.5 C':.5 A:.5
  C':1 B:1 A:2
`);

const SONG = [
  ...VERSE, ...phrase("G#:.5 F:.5 G#:2"),
  ...VERSE, ...phrase("G#:.5 F:.5 E:2"),
  ...NERANENA, ...NERANENA,
  ...URU
];

// 48 kHz stereo 16-bit, which is what Discord takes.
function render() {
  const song = Buffer.concat(SONG.map(note => {
    const [name, beats] = note.split(":");
    const length = Math.round(Number(beats) * BEAT_SECONDS * RATE);
    const pcm = Buffer.alloc(length * 4);

    for (let i = 0; i < length; i++) {
      const angle = 2 * Math.PI * PITCH[name] * i / RATE;
      // Short fades stop clicks and keep repeated notes apart.
      const fade = Math.min(1, i / (RATE * 0.01), (length - i) / (RATE * 0.05));
      const wave = (Math.sin(angle) + 0.3 * Math.sin(2 * angle) + 0.15 * Math.sin(3 * angle)) / 1.45;
      const sample = Math.round(wave * fade * VOLUME * 32767);
      pcm.writeInt16LE(sample, i * 4);
      pcm.writeInt16LE(sample, i * 4 + 2);
    }
    return pcm;
  }));

  const clip = song.subarray(0, SECONDS * RATE * 4);
  const samples = clip.length / 4;
  for (let i = 0; i < samples; i++) {
    const gain = 1 - i / (samples - 1);
    const sample = Math.round(clip.readInt16LE(i * 4) * gain);
    clip.writeInt16LE(sample, i * 4);
    clip.writeInt16LE(sample, i * 4 + 2);
  }
  return clip;
}

const audio = render();

// Fed 20 ms at a time, so encoding never stalls the bot's listening.
function* frames() {
  for (let at = 0; at < audio.length; at += 3840) yield audio.subarray(at, at + 3840);
}

const players = new WeakMap();

// Start the song, unless it's already playing on this connection.
function playSong(connection) {
  let player = players.get(connection);
  if (!player) {
    player = createAudioPlayer();
    player.on("error", error => console.error("Could not play the song:", error.message));
    connection.subscribe(player);
    connection.once(VoiceConnectionStatus.Destroyed, () => player.stop(true));
    players.set(connection, player);
  }
  if (player.state.status !== AudioPlayerStatus.Idle) return;

  player.play(createAudioResource(Readable.from(frames()), { inputType: StreamType.Raw }));
}

module.exports = { playSong };
