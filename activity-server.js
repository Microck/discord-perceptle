import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { RESTJSONErrorCodes } from 'discord.js';
import { parseResult } from './scores.js';

const discordApi = 'https://discord.com/api/v10';

async function jsonBody(request) {
  let body = '';
  for await (const chunk of request.setEncoding('utf8')) {
    body += chunk;
    if (body.length > 4096) throw new Error('Request body too large');
  }
  return JSON.parse(body);
}

function reply(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}

export function startActivityServer({ applicationId, secret, guild, scores, port }) {
  const assets = new Map([
    ['/', ['text/html; charset=utf-8', './activity/index.html']],
    ['/activity.js', ['text/javascript; charset=utf-8', './activity/build/activity.js']],
    ['/assets/api-B-Eq4zSx.css', ['text/css; charset=utf-8', './activity/assets/api-B-Eq4zSx.css']],
  ].map(([route, [type, file]]) => [route, [type, readFileSync(new URL(file, import.meta.url))]]));

  const server = createServer(async (request, response) => {
    const path = request.url.split('?')[0];
    try {
      if (request.method === 'GET' && assets.has(path)) {
        const [type, body] = assets.get(path);
        response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
        response.end(body);
        return;
      }
      if (request.method === 'GET' && path === '/activity-config') {
        return reply(response, 200, { applicationId, guildId: guild.id });
      }
      if (request.method === 'POST' && path === '/activity-token') {
        const body = await jsonBody(request);
        const code = body?.code;
        if (typeof code !== 'string' || !code) return reply(response, 400, {});
        const token = await fetch(`${discordApi}/oauth2/token`, {
          method: 'POST',
          body: new URLSearchParams({
            client_id: applicationId,
            client_secret: secret,
            grant_type: 'authorization_code',
            code,
          }),
          signal: AbortSignal.timeout(5000),
        });
        if (!token.ok) {
          const { error } = await token.json();
          console.error('Discord OAuth exchange failed', token.status, error);
          return reply(response, 401, {});
        }
        const { access_token } = await token.json();
        return reply(response, 200, { access_token });
      }
      if (request.method === 'POST' && path === '/activity-score') {
        const authorization = request.headers.authorization;
        if (!authorization?.startsWith('Bearer ')) return reply(response, 401, {});
        const result = parseResult(await jsonBody(request));
        if (!result) return reply(response, 400, { message: 'Invalid daily result.' });
        const identity = await fetch(`${discordApi}/oauth2/@me`, {
          headers: { authorization },
          signal: AbortSignal.timeout(5000),
        });
        if (!identity.ok) return reply(response, 401, {});
        const auth = await identity.json();
        if (auth.application?.id !== applicationId || !auth.user?.id) return reply(response, 403, {});
        const member = await guild.members.fetch({ user: auth.user.id, force: true }).catch(error => {
          if (error.code === RESTJSONErrorCodes.UnknownMember) return null;
          throw error;
        });
        if (!member) return reply(response, 403, {});
        const saved = scores.record(guild.id, member.id, result.puzzle, result.total);
        return reply(response, 200, {
          message: saved ? 'Score saved to the Discord leaderboard.' : 'Your first score is already on the Discord leaderboard.',
        });
      }
      reply(response, 404, {});
    } catch (error) {
      if (error instanceof SyntaxError) return reply(response, 400, {});
      console.error('Perceptle Activity request failed', error.message);
      reply(response, 500, {});
    }
  });

  return server.listen(port, '0.0.0.0');
}
