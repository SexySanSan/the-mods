// Send someone the warning in a private message, at most once a day.
const WARNING = "i know where you live, be careful.";
const DAY_MS = 24 * 60 * 60 * 1000;

// People being messaged right now, so two quick triggers can't send two.
const sending = new Set();

async function warn(member) {
  if (sending.has(member.id)) return;
  sending.add(member.id);
  try {
    const dm = await member.createDM();
    // The chat history is the record, so a restart can't reset the day.
    const recent = await dm.messages.fetch({ limit: 50 });
    const already = recent.some(message =>
      message.author.id === member.client.user.id &&
      message.content === WARNING &&
      Date.now() - message.createdTimestamp < DAY_MS
    );
    if (!already) await dm.send(WARNING);
  } catch (error) {
    // People can block messages from server members.
    console.error("Could not message", member.id, error.message);
  } finally {
    sending.delete(member.id);
  }
}

module.exports = { warn };
