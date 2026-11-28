import { once } from 'node:events';
import { Client, Events, GatewayIntentBits, SlashCommandBuilder } from 'discord.js';
import { startActivityServer } from './activity-server.js';
import { openScores } from './scores.js';
import { PLAY_BUTTON, startReminders, startScoreAnnouncements } from './reminders.js';

const {
  DISCORD_TOKEN: token,
  DISCORD_GUILD_ID: guildId,
  DISCORD_CLIENT_SECRET: secret,
  PORT: port = '3000',
  DISCORD_REMINDER_CHANNEL_ID: reminderChannel,
  DISCORD_REMINDER_TIME_UTC: reminderTime = '16:00',
  DISCORD_DB_PATH: dbPath = 'perceptle.sqlite',
} = process.env;

if (!token || !guildId || !secret) {
  console.error('Set DISCORD_TOKEN, DISCORD_GUILD_ID, and DISCORD_CLIENT_SECRET before starting the bot.');
  process.exit(1);
}

if (!/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(reminderTime)) {
  throw new Error('DISCORD_REMINDER_TIME_UTC must use HH:MM in UTC.');
}

const command = new SlashCommandBuilder()
  .setName('perceptle')
  .setDescription('Play Perceptle and compare daily scores')
  .addSubcommand(sub => sub.setName('play').setDescription('Open the daily puzzle'))
  .addSubcommand(sub => sub.setName('leaderboard').setDescription('See this server’s top scores')
    .addIntegerOption(option => option.setName('puzzle').setDescription('Puzzle number')
      .setMinValue(1).setMaxValue(999_999_999)));

const client = new Client({
  intents: [GatewayIntentBits.Guilds],
  allowedMentions: { parse: [], repliedUser: false },
});
const scores = openScores(dbPath);
client.on(Events.Error, error => console.error('Discord client error', error));

client.once(Events.ClientReady, async ready => {
  try {
    const guild = await ready.guilds.fetch(guildId);
    await guild.commands.create(command.toJSON());
    const channel = reminderChannel ? await guild.channels.fetch(reminderChannel) : null;
    if (reminderChannel && !channel?.isSendable()) throw new Error('The Perceptle reminder channel cannot receive messages.');
    const server = startActivityServer({ applicationId: ready.application.id, secret, guild, scores, port: Number(port) });
    await once(server, 'listening');
    if (channel) {
      startReminders(channel, scores, reminderTime);
      startScoreAnnouncements(channel, scores);
    }
    console.log(`Ready as ${ready.user.tag}`);
  } catch (error) {
    console.error('Could not start Perceptle', error);
    process.exitCode = 1;
    client.destroy();
    scores.close();
  }
});

client.on(Events.InteractionCreate, async interaction => {
  if (interaction.guildId !== guildId) return;
  if (interaction.isButton() && interaction.customId === PLAY_BUTTON) {
    await interaction.launchActivity().catch(error => console.error('Could not launch Perceptle', error.message));
    return;
  }

  if (!interaction.isChatInputCommand() || interaction.commandName !== 'perceptle') return;

  try {
    const action = interaction.options.getSubcommand();
    if (action === 'play') await interaction.launchActivity();
    if (action === 'leaderboard') {
      await interaction.reply(scores.leaderboard(guildId, interaction.options.getInteger('puzzle')));
    }
  } catch (error) {
    console.error('Could not handle /perceptle', error.message);
  }
});

await client.login(token);
