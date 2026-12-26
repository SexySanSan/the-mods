// Push to talk jail: take away roles for 30 seconds, then give them back.
const { isImmune } = require("./immune");

const JAIL_MS = 30000;

// One entry per server, so a second trigger can't overlap a running jail.
const active = new Map();

// Returns how many people had roles taken away.
async function activateJail(channel, exemptId) {
  const guild = channel.guild;
  if (active.has(guild.id)) return 0;

  const jail = { guild, taken: new Map(), timer: null, cancelled: false };
  active.set(guild.id, jail);

  const members = [...channel.members.values()].filter(m =>
    !m.user.bot && m.id !== exemptId && !isImmune(guild.id, m.id));

  let jailed = 0;
  jail.removing = Promise.all(members.map(async member => {
    // Discord only lets a bot manage roles below its own. @everyone and
    // integration roles (like Server Booster) can't be removed at all.
    const ids = member.roles.cache
      .filter(role => role.id !== guild.id && !role.managed && role.editable)
      .map(role => role.id);
    if (ids.length === 0) return;

    // Logged so roles can be restored by hand if the bot dies mid-jail.
    console.log(`Taking roles from ${member.id}: ${ids.join(",")}`);
    jail.taken.set(member.id, ids);
    try {
      await member.roles.remove(ids, "PTT Jail activated");
      jailed++;
    } catch (error) {
      console.error("Could not take roles from", member.id, error.message);
    }
  }));

  await jail.removing;
  console.log("PTT Jail activated!");
  if (!jail.cancelled) jail.timer = setTimeout(() => release(guild.id), JAIL_MS);
  return jailed;
}

async function restore(jail, memberId) {
  const ids = jail.taken.get(memberId);
  if (!ids) return;

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const member = await jail.guild.members.fetch(memberId);
      await member.roles.add(ids, "PTT Jail released");
      jail.taken.delete(memberId);
      return;
    } catch (error) {
      console.error(`Could not give roles back to ${memberId} (try ${attempt}):`, error.message);
      await new Promise(resolve => setTimeout(resolve, 2000 * attempt));
    }
  }
}

// Let one person out early. Everyone else stays until the timer ends.
async function releaseMember(guildId, memberId) {
  const jail = active.get(guildId);
  if (!jail) return;
  await jail.removing;
  await restore(jail, memberId);
}

// Give everyone their roles back and end the jail.
function release(guildId) {
  const jail = active.get(guildId);
  if (!jail) return;
  // The timer and "sorry" can both ask, so only release once.
  return jail.releasing ??= finish(jail);
}

async function finish(jail) {
  clearTimeout(jail.timer);
  jail.cancelled = true;
  await jail.removing;

  await Promise.all([...jail.taken.keys()].map(memberId => restore(jail, memberId)));

  active.delete(jail.guild.id);
  console.log("PTT Jail released!");
}

const releaseAll = () => Promise.all([...active.keys()].map(release));

module.exports = { activateJail, release, releaseAll, releaseMember };
