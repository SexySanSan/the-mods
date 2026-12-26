// Join in with the text chat, a bit cursed. The replies are written by a small
// open model (Qwen2.5 1.5B, Apache 2.0) running inside the bot: no key, no cost
// per message, and nothing typed in the server leaves it.
const path = require("path");
const { isImmune } = require("./immune");

// Downloaded the first time he speaks, about 1.1 GB.
const MODEL = "hf:Qwen/Qwen2.5-1.5B-Instruct-GGUF/qwen2.5-1.5b-instruct-q4_k_m.gguf";
const FOLDER = path.join(__dirname, "llm");
// The model needs about 1.5 GB of memory, so let it go when chat is quiet.
const UNLOAD_MS = 10 * 60000;

// How often he butts in without being spoken to.
const CHANCE = 1 / 12;
const QUIET_MS = 60000;
// So spamming his name can't use up the free quota.
const CALLED_MS = 5000;
// Share of the times he butts in with just an emoji.
const EMOJI_CHANCE = 0.3;
const EMOJIS = ["👁️", "🕯️", "🦷", "🪞", "🕳️", "🐀", "🫀", "🚪"];

const PERSONA = `You are "the mods", a creepy presence haunting a Discord server. Reply with ONE short lowercase sentence about what the person said. Be deadpan, absurd, unsettling and a little funny, like something that lives in their walls. Never be mean or rude.`;

// Examples of the voice, which a small model needs more than rules.
const EXAMPLES = [
  ["sam: i just made a sandwich", "i watched you. you forgot the corner. the corner remembers."],
  ["alex: anyone wanna play minecraft", "yes. i have been waiting under your bed with a diamond pickaxe."],
  ["jo: i'm so tired", "sleep then. i will count your teeth while you are away."],
  ["kim: what should i eat", "the soup. not your soup. the other soup, behind the wall."]
];

const lastSpoke = new Map();

let model;
let unloadTimer;

async function load() {
  const { getLlama, resolveModelFile } = await import("node-llama-cpp");
  const llama = await getLlama({ gpu: false });
  return llama.loadModel({ modelPath: await resolveModelFile(MODEL, FOLDER) });
}

async function write(line) {
  const { LlamaChatSession } = await import("node-llama-cpp");
  clearTimeout(unloadTimer);
  model ??= load();
  let context;
  try {
    const loaded = await model;
    // Two threads, so he can still listen to the call while thinking.
    context = await loaded.createContext({ contextSize: 2048, threads: 2 });
    const session = new LlamaChatSession({ contextSequence: context.getSequence() });
    session.setChatHistory([
      { type: "system", text: PERSONA },
      ...EXAMPLES.flatMap(([said, reply]) => [
        { type: "user", text: said },
        { type: "model", response: [reply] }
      ])
    ]);
    const text = await session.prompt(line, {
      maxTokens: 60,
      temperature: 0.9,
      topP: 0.9,
      repeatPenalty: { penalty: 1.1 },
      signal: AbortSignal.timeout(60000)
    });
    return text.trim();
  } catch (error) {
    // A failed download or load is tried again next time.
    if (!context) model = undefined;
    throw error;
  } finally {
    await context?.dispose();
    unloadTimer = setTimeout(unload, UNLOAD_MS);
  }
}

async function unload() {
  if (thinking || !model) return;
  const loaded = model;
  model = undefined;
  await (await loaded).dispose();
}

// One reply at a time.
let thinking = false;

// Answer when spoken to, and now and then when not.
async function chat(message) {
  if (!message.guild || message.author.bot || message.system) return;
  // Without the Message Content intent, most messages arrive empty.
  if (!message.cleanContent) return;

  const { channelId, client } = message;
  const called = message.mentions.users.has(client.user.id) || /\bthe mods\b/i.test(message.content);
  const waited = Date.now() - (lastSpoke.get(channelId) ?? 0);
  if (called ? waited < CALLED_MS : waited < QUIET_MS || Math.random() >= CHANCE || isImmune(message.author.id)) return;

  try {
    if (!called && Math.random() < EMOJI_CHANCE) {
      lastSpoke.set(channelId, Date.now());
      await message.react(EMOJIS[Math.floor(Math.random() * EMOJIS.length)]);
      return;
    }
    if (thinking) return;
    thinking = true;
    lastSpoke.set(channelId, Date.now());
    try {
      const name = message.member?.displayName ?? message.author.username;
      const text = await write(`${name}: ${message.cleanContent.slice(0, 500)}`);
      // Never ping anyone, whatever the model writes.
      if (text) await message.reply({ content: text.slice(0, 500), allowedMentions: { parse: [], repliedUser: false } });
    } finally {
      thinking = false;
    }
  } catch (error) {
    console.error("Could not chat:", error.message);
  }
}

module.exports = { chat };
