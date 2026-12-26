// "donnie" sends one private message to one person, at most once a day.
const TARGET_ID = "1342781298221256764";
const MESSAGE = "DOnNIe dIFFeReNCe";
const DAY_MS = 24 * 60 * 60 * 1000;

// So two quick triggers can't send two.
let sending = false;

async function donnie(client) {
  if (sending) return;
  sending = true;
  try {
    const user = await client.users.fetch(TARGET_ID);
    const dm = await user.createDM();
    // The chat history is the record, so a restart can't reset the day.
    const recent = await dm.messages.fetch({ limit: 50 });
    const already = recent.some(message =>
      message.author.id === client.user.id &&
      message.content === MESSAGE &&
      Date.now() - message.createdTimestamp < DAY_MS
    );
    if (!already) await dm.send(MESSAGE);
  } catch (error) {
    // People can block messages from server members.
    console.error("Could not message", TARGET_ID, error.message);
  } finally {
    sending = false;
  }
}

module.exports = { donnie };
