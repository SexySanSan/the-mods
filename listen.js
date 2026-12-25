// Listen to a voice call and report when someone says the jail phrase.
const { EndBehaviorType } = require("@discordjs/voice");
const prism = require("prism-media");
const OpenAI = require("openai");

// Audio from Discord is 48 kHz stereo 16-bit.
const BYTES_PER_SECOND = 48000 * 2 * 2;
const MIN_BYTES = BYTES_PER_SECOND * 0.8;
const MAX_BYTES = BYTES_PER_SECOND * 8;
const OVERLAP_BYTES = BYTES_PER_SECOND * 3;

const openai = process.env.OPENAI_API_KEY ? new OpenAI() : null;
const listening = new WeakSet();

function isJailPhrase(text) {
  const words = text.toLowerCase().replace(/['’]/g, "").replace(/[^a-z]+/g, " ");
  return /\bmods? push to talk jail\b/.test(words);
}

function toWav(pcm) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(2, 22); // channels
  header.writeUInt32LE(48000, 24);
  header.writeUInt32LE(BYTES_PER_SECOND, 28);
  header.writeUInt16LE(4, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

async function transcribe(pcm) {
  const result = await openai.audio.transcriptions.create({
    file: await OpenAI.toFile(toWav(pcm), "speech.wav"),
    model: "gpt-4o-mini-transcribe",
    language: "en"
  });
  return result.text;
}

// Returns false when there is no OpenAI key, so nothing can be heard.
function listen(connection, onPhrase) {
  if (!openai) return false;
  if (listening.has(connection)) return true;
  listening.add(connection);

  const { receiver } = connection;

  receiver.speaking.on("start", userId => {
    if (receiver.subscriptions.has(userId)) return;

    const opus = receiver.subscribe(userId, {
      end: { behavior: EndBehaviorType.AfterSilence, duration: 800 }
    });
    const decoder = new prism.opus.Decoder({ rate: 48000, channels: 2, frameSize: 960 });
    let chunks = [];
    let size = 0;

    const check = async pcm => {
      if (pcm.length < MIN_BYTES) return;
      try {
        if (isJailPhrase(await transcribe(pcm))) await onPhrase(userId);
      } catch (error) {
        console.error("Could not check speech:", error.message);
      }
    };

    decoder.on("data", chunk => {
      chunks.push(chunk);
      size += chunk.length;
      // Long speech is checked in pieces that overlap, so the phrase isn't cut.
      if (size >= MAX_BYTES) {
        const pcm = Buffer.concat(chunks);
        check(pcm);
        chunks = [pcm.subarray(pcm.length - OVERLAP_BYTES)];
        size = OVERLAP_BYTES;
      }
    });
    decoder.on("end", () => check(Buffer.concat(chunks)));

    const fail = error => {
      console.error("Voice receive error:", error.message);
      opus.destroy();
      decoder.destroy();
    };
    opus.on("error", fail);
    decoder.on("error", fail);
    opus.pipe(decoder);
  });

  return true;
}

module.exports = { listen, isJailPhrase };
