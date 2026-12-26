// "bot" switches immunity on and off, and only for this one person
// (sexysansan09). While it's on, the bot leaves them alone.
const OWNER_ID = "1155064572638679113";

const ON = "you're immune.";
const OFF = "you're not immune anymore.";

let immune = false;

const isImmune = userId => immune && userId === OWNER_ID;

// Returns whether they're immune now, or null for anyone else.
function toggleImmune(userId) {
  if (userId !== OWNER_ID) return null;
  immune = !immune;
  return immune;
}

// Tell them which way it went.
async function tellImmune(member, on) {
  try {
    await member.send(on ? ON : OFF);
  } catch (error) {
    console.error("Could not message", member.id, error.message);
  }
}

// The last of those messages is the record, so a restart can't switch it off.
async function restoreImmune(client) {
  try {
    const user = await client.users.fetch(OWNER_ID);
    const dm = await user.createDM();
    const messages = await dm.messages.fetch({ limit: 50 });
    const last = [...messages.values()]
      .filter(m => m.author.id === client.user.id && (m.content === ON || m.content === OFF))
      .sort((a, b) => b.createdTimestamp - a.createdTimestamp)[0];
    immune = last?.content === ON;
  } catch (error) {
    console.error("Could not check immunity:", error.message);
  }
}

module.exports = { OWNER_ID, isImmune, toggleImmune, tellImmune, restoreImmune };
