# Discord Perceptle

Play the daily [Perceptle](https://perceptle.com) puzzle inside Discord and compare scores on your server. Each install serves one Discord server and stores scores in a local SQLite database.

## Host it

You need Node.js 24 or later, a Discord server you can manage, and a public HTTPS hostname that forwards requests to the Node process.

1. Create an application in the [Discord Developer Portal](https://discord.com/developers/applications). Copy the bot token from **Bot** and the client secret from **OAuth2**.
2. Under **Installation**, enable **Guild Install** and add the `bot` and `applications.commands` scopes. Install the app in your server. If you want reminders and announcements, give the bot **View Channel**, **Send Messages**, and **Read Message History** in the announcement channel.
3. Under **Activities**, configure a **URL Mapping** with prefix `/` and your public HTTPS hostname as the target, then enable Activities. Follow Discord's [Activity setup guide](https://github.com/discord/discord-api-docs/blob/main/developers/activities/building-an-activity.mdx) to make the Activity available to your players.
4. Clone the repo and install the dependencies.

   ```sh
   git clone https://github.com/Microck/discord-perceptle.git
   cd discord-perceptle
   npm ci
   cp .env.example .env
   ```

   On PowerShell, replace the last command with `Copy-Item .env.example .env`.

5. Fill in `DISCORD_TOKEN`, `DISCORD_CLIENT_SECRET`, and `DISCORD_GUILD_ID` in `.env`. To copy the server ID, enable Developer Mode in Discord and use **Copy Server ID** from the server's context menu.
6. Run `npm start` from the repository root. Once it logs `Ready as …`, run `/perceptle play` in your server, finish the puzzle, and check `/perceptle leaderboard`.

The same process connects to Discord and serves the Activity over HTTP on port 3000 by default. Point your HTTPS reverse proxy or tunnel at that port. Keep the process running with your host's service manager. Keep the SQLite file on persistent storage and back it up if you want to retain scores across redeploys.

| Optional setting | Default | What it controls |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port for the Activity |
| `DISCORD_DB_PATH` | `perceptle.sqlite` | SQLite path in a writable directory |
| `DISCORD_REMINDER_CHANNEL_ID` | Empty | Channel for reminders, scores, and daily recaps |
| `DISCORD_REMINDER_TIME_UTC` | `16:00` | Reminder time in UTC, written as `HH:MM` |

The Activity includes the prebuilt game JavaScript and CSS. A fresh install can serve those files directly. The leaderboard accepts scores submitted by the Activity client and is intended for friendly play.
