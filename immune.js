// People who said "candy": the bot leaves them alone until it restarts.
const immune = new Set();

const key = (guildId, userId) => `${guildId}:${userId}`;

const makeImmune = (guildId, userId) => immune.add(key(guildId, userId));
const isImmune = (guildId, userId) => immune.has(key(guildId, userId));

module.exports = { makeImmune, isImmune };
