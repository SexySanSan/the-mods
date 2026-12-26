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
const VOLUME = 0.03;
// An eighth note, so the tune runs at 120 beats a minute.
const EIGHTH_SECONDS = 0.25;
const RATE = 48000;
// How long it plays, getting quieter the whole way.
const SECONDS = 10;

const PITCH = {
  A2: 110, D3: 146.83, E3: 164.81, F3: 174.61, "G#3": 207.65, A3: 220, B3: 246.94, C4: 261.63,
  D: 293.66, E: 329.63, F: 349.23, "G#": 415.3, A: 440, B: 493.88, "C'": 523.25
};

// "note:eighths", one bar per line.
const notes = text => text.trim().split(/\s+/).map(note => {
  const [name, eighths] = note.split(":");
  return { name, eighths: Number(eighths) };
});

// The opening, which everyone knows. Ten seconds is about five bars.
const OPENING = `
  E:2 E:3 G#:1 F:1 E:1
  G#:2 G#:3 B:1 A:1 G#:1
  A:2 A:3 C':1 B:1 A:1
`;
const MELODY = notes(`
  ${OPENING} G#:2 F:.5 G#:.5 F:1 E:2 D:.5 F:.5 E:1
  ${OPENING} G#:2 F:.5 G#:.5 F:1 E:4
`);

// Oom-pah backing: each beat is a bass note, then a chord.
const CHORDS = { E: ["E3", "G#3", "B3"], Am: ["A2", "A3", "C4"], Dm: ["D3", "F3", "A3"] };
const BEATS = `
  E E E E  E E E E  Am Am Am Am  E Dm E E
  E E E E  E E E E  Am Am Am Am  E Dm E E
`.trim().split(/\s+/);

// Add one note into the mix, starting at the given eighth.
function add(mix, frequencies, start, eighths, level) {
  const from = Math.round(start * EIGHTH_SECONDS * RATE);
  const length = Math.round(eighths * EIGHTH_SECONDS * RATE);

  for (let i = 0; i < length && from + i < mix.length; i++) {
    // Short fades stop clicks and keep repeated notes apart.
    const fade = Math.min(1, i / (RATE * 0.01), (length - i) / (RATE * 0.04));
    for (const frequency of frequencies) {
      const angle = 2 * Math.PI * frequency * i / RATE;
      // Extra overtones give a reedy, accordion-like sound.
      const wave = Math.sin(angle) + 0.5 * Math.sin(2 * angle) + 0.35 * Math.sin(3 * angle) + 0.2 * Math.sin(4 * angle);
      mix[from + i] += wave / 2.05 * fade * level / frequencies.length;
    }
  }
}

// 48 kHz stereo 16-bit, which is what Discord takes.
function render() {
  const mix = new Float32Array(SECONDS * RATE);

  let at = 0;
  for (const { name, eighths } of MELODY) {
    add(mix, [PITCH[name]], at, eighths, 0.7);
    at += eighths;
  }
  BEATS.forEach((chord, beat) => {
    const [bass, ...upper] = CHORDS[chord].map(name => PITCH[name]);
    add(mix, [bass], beat * 2, 0.8, 0.3);
    add(mix, upper, beat * 2 + 1, 0.8, 0.2);
  });

  const pcm = Buffer.alloc(mix.length * 4);
  for (let i = 0; i < mix.length; i++) {
    const gain = 1 - i / (mix.length - 1);
    const sample = Math.round(mix[i] * gain * VOLUME * 32767);
    pcm.writeInt16LE(sample, i * 4);
    pcm.writeInt16LE(sample, i * 4 + 2);
  }
  return pcm;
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
