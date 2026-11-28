import { createHash } from 'node:crypto';
import { madridPuzzle } from './scores.js';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';

export const PLAY_BUTTON = 'perceptle:play';

function playRow() {
  const button = new ButtonBuilder()
    .setCustomId(PLAY_BUTTON)
    .setLabel('Play now!')
    .setStyle(ButtonStyle.Primary);
  return new ActionRowBuilder().addComponents(button);
}

export function startReminders(channel, scores, time) {
  const row = playRow();
  let sending = false;

  async function tick() {
    const [date, utcTime] = new Date().toISOString().split('T');
    if (sending || utcTime.slice(0, 5) < time || scores.lastReminder(channel.id) === date) return;
    sending = true;
    try {
      await channel.send({
        content: 'Today’s Perceptle is ready.',
        components: [row],
        nonce: date,
        enforceNonce: true,
      });
      scores.recordReminder(channel.id, date);
    } finally {
      sending = false;
    }
  }

  const check = () => tick().catch(error => console.error('Could not post Perceptle reminder', error));
  setInterval(check, 30_000);
  void check();
}

export function startScoreAnnouncements(channel, scores) {
  const row = playRow();
  let publishing = false;

  async function tick() {
    if (publishing) return;
    publishing = true;
    try {
      const guild = channel.guildId;
      const closedPuzzle = madridPuzzle() - 1;
      for (const { puzzle, player, score } of scores.pendingShares(guild)) {
        await sendAnnouncement(channel, `score:${puzzle}:${player}`, formatScore(puzzle, player, score), {
          components: [row],
          flags: MessageFlags.SuppressNotifications,
          replyTo: scores.lastRecapMessage(channel.id),
        });
        scores.markShared(guild, puzzle, player);
      }

      const recap = scores.nextRecap(guild, closedPuzzle);
      if (recap) {
        const { puzzle, streak, results } = recap;
        const message = await sendAnnouncement(channel, `winner:${puzzle}`, formatRecap(streak, results), {
          components: [row],
          replyTo: scores.lastRecapMessage(channel.id),
        });
        scores.markWinnerPosted(guild, puzzle);
        scores.recordRecapMessage(channel.id, message.id);
      }
    } finally {
      publishing = false;
    }
  }

  const check = () => tick().catch(error => console.error('Could not post Perceptle results', error.message));
  setInterval(check, 5_000);
  void check();
}

function sendAnnouncement(channel, key, content, { components = [], flags, replyTo } = {}) {
  const nonce = createHash('sha256').update(`${channel.id}:${key}`).digest('base64url').slice(0, 25);
  const payload = {
    content,
    components,
    nonce,
    enforceNonce: true,
    allowedMentions: { parse: [], repliedUser: false },
  };
  if (flags) payload.flags = flags;
  if (replyTo) payload.reply = { messageReference: replyTo, failIfNotExists: false };
  return channel.send(payload);
}

export function formatScore(puzzle, player, score) {
  return `<@${player}> scored **${score}/100** in Perceptle **#${puzzle}**.`;
}

export function formatRecap(streak, results) {
  const groups = new Map();
  for (const { player, score } of results) {
    if (!groups.has(score)) groups.set(score, []);
    groups.get(score).push(`<@${player}>`);
  }
  const lines = [];
  let top = true;
  for (const [score, players] of groups) {
    const prefix = top ? '👑 ' : '';
    const shown = players.slice(0, 50).join(' ');
    const others = players.length > 50 ? ` and ${players.length - 50} others` : '';
    lines.push(`${prefix}${score}/100: ${shown}${others}`);
    top = false;
  }
  return `Your group is on a ${streak} day streak! 🔥 Here are yesterday's results:\n${lines.join('\n')}`;
}
