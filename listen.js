// Listen to a voice call and report when someone says a trigger word.
// Speech is recognised on this machine, so no audio leaves the bot.
const path = require("path");
const { EndBehaviorType } = require("@discordjs/voice");
const prism = require("prism-media");
const sherpa = require("sherpa-onnx-node");

const model = file => path.join(__dirname, "model", file);

const spotter = new sherpa.KeywordSpotter({
  featConfig: { sampleRate: 16000, featureDim: 80 },
  modelConfig: {
    transducer: {
      encoder: model("encoder.onnx"),
      decoder: model("decoder.onnx"),
      joiner: model("joiner.onnx")
    },
    tokens: model("tokens.txt"),
    numThreads: 1
  },
  keywordsFile: model("keywords.txt"),
  // Raise the threshold if it triggers by accident, lower it if it misses.
  keywordsScore: 1.0,
  keywordsThreshold: 0.25
});

const listening = new WeakSet();

// Discord sends 48 kHz stereo 16-bit; the model wants 16 kHz mono floats.
function toModelAudio(pcm) {
  const out = new Float32Array(Math.floor(pcm.length / 12));
  for (let i = 0; i < out.length; i++) {
    let sum = 0;
    for (let j = 0; j < 6; j++) sum += pcm.readInt16LE(i * 12 + j * 2);
    out[i] = sum / 6 / 32768;
  }
  return out;
}

// Feed one stretch of speech in as it arrives; returns a function per chunk.
function phraseDetector(onPhrase) {
  const stream = spotter.createStream();
  const heard = new Set();

  const accept = samples => {
    stream.acceptWaveform({ sampleRate: 16000, samples });
    while (spotter.isReady(stream)) {
      spotter.decode(stream);
      const { keyword } = spotter.getResult(stream);
      if (keyword) {
        spotter.reset(stream);
        if (!heard.has(keyword)) onPhrase(keyword);
        heard.add(keyword);
      }
    }
  };

  accept(new Float32Array(8000)); // half a second of lead-in silence
  return {
    write: pcm => accept(toModelAudio(pcm)),
    end: () => accept(new Float32Array(16000)) // flush the last word
  };
}

function listen(connection, onPhrase) {
  if (listening.has(connection)) return;
  listening.add(connection);

  const { receiver } = connection;

  receiver.speaking.on("start", userId => {
    if (receiver.subscriptions.has(userId)) return;

    const opus = receiver.subscribe(userId, {
      end: { behavior: EndBehaviorType.AfterSilence, duration: 800 }
    });
    const decoder = new prism.opus.Decoder({ rate: 48000, channels: 2, frameSize: 960 });
    const detector = phraseDetector(keyword => {
      Promise.resolve(onPhrase(userId, keyword))
        .catch(error => console.error(`${keyword} failed:`, error.message));
    });

    decoder.on("data", detector.write);
    decoder.on("end", detector.end);

    const fail = error => {
      console.error("Voice receive error:", error.message);
      opus.destroy();
      decoder.destroy();
    };
    opus.on("error", fail);
    decoder.on("error", fail);
    opus.pipe(decoder);
  });
}

module.exports = { listen };
