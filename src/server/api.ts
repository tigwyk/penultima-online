import type { IncomingMessage } from 'node:http';
import { CLOSE } from '../shared/protocol.ts';
import { SESSION_MS, cleanEmail, type Account, type Accounts } from './accounts.ts';
import { printLink, type SendLink } from './mail.ts';
import type { GameServer } from './server.ts';
import type { Simulation } from './simulation.ts';
import { Limit, readBody, reply, sessionOf, setSession, type Route, type Web } from './web.ts';

const HOUR_MS = 60 * 60_000;
const LINKS_PER_EMAIL = 3;
const LINKS_PER_ADDRESS = 10;

export interface ApiOptions {
  web: Web;
  accounts: Accounts;
  simulation: Simulation;
  game: GameServer;
  sendLink: SendLink;
  inviteOnly: boolean;
  /** Whether a host such as Railway stands in front and says in X-Real-IP who is asking. */
  behindProxy: boolean;
}

/** What the title screen asks for: signing in and out, characters, and leaving for good. */
export function accountRoutes({ web, accounts, simulation, game, sendLink, inviteOnly, behindProxy }: ApiOptions): Route {
  const byEmail = new Limit(LINKS_PER_EMAIL, HOUR_MS);
  const byAddress = new Limit(LINKS_PER_ADDRESS, HOUR_MS);

  const posts: Record<string, (body: Record<string, unknown>, account: Account, session: string) => Promise<[number, object]>> = {
    'sign-out': async ({ everywhere }, { id }, session) => {
      if (everywhere === true) await accounts.signOutEverywhere(id);
      else await accounts.signOut(session);
      game.kick({ account: id, ...(everywhere !== true && { session }) }, CLOSE.signedOut, 'You signed out');
      return [200, {}];
    },
    agree: async (_, { id }) => {
      await accounts.agree(id);
      return [200, {}];
    },
    'delete-character': async ({ name }, { id }) => {
      const character = simulation.charactersOf(id).find((own) => own.name === name);
      if (!character) return [404, { error: 'unknown' }];
      if (character.present) return [409, { error: 'present' }];
      simulation.remove(character.id);
      return [200, {}];
    },
    'delete-account': async ({ email }, account) => {
      if (email !== account.email) return [400, { error: 'invalid' }];
      if (simulation.charactersOf(account.id).some(({ present }) => present)) return [409, { error: 'present' }];
      await accounts.delete(account);
      // From here on the characters belong to nobody. After a crash they are removed at the start.
      game.kick({ account: account.id }, CLOSE.signedOut, 'Your account was deleted');
      for (const { id } of simulation.charactersOf(account.id)) simulation.remove(id);
      return [200, {}];
    },
  };

  return async (request, response, path) => {
    if (!path.startsWith('/api/')) return false;
    const session = sessionOf(request, web.secure);
    if (path === '/api/me' && request.method === 'GET') {
      const account = session && await accounts.of(session);
      reply(response, 200, {
        inviteOnly,
        /** While there is no mail service, on the machine of whoever runs the game. */
        linksPrinted: sendLink === printLink,
        account: account && {
          email: account.email, admin: account.admin, agreed: account.agreed, ban: account.ban, characters: simulation.charactersOf(account.id),
        },
      });
      return true;
    }
    const action = path.slice('/api/'.length);
    const known = Object.hasOwn(posts, action);
    if (!known && action !== 'link' && action !== 'sign-in') return false;
    const body = await readBody(request, web.origins);
    if (!body) reply(response, 400, { error: 'invalid' });
    else if (action === 'link') {
      const email = cleanEmail(body.email);
      if (!email) reply(response, 400, { error: 'invalid' });
      else if (!byAddress.allows(addressOf(request)) || !byEmail.allows(email)) reply(response, 429, { error: 'tooOften' });
      else {
        // Answered before anything is looked up, so that nobody can tell which addresses are known.
        reply(response, 200, {});
        try {
          const secret = await accounts.createLink(email, inviteOnly);
          // Behind the #, so that it is never part of a request, and so of no log.
          if (secret) await sendLink(email, `${web.publicUrl}/#sign-in=${secret}`);
        } catch (error) {
          console.error('A link could not be sent:', (error as Error).message);
        }
      }
    } else if (action === 'sign-in') {
      const secret = typeof body.link === 'string' ? await accounts.signIn(body.link) : null;
      if (secret) setSession(response, web.secure, secret, SESSION_MS);
      reply(response, secret ? 200 : 403, secret ? {} : { error: 'expired' });
    } else {
      const account = session && await accounts.of(session);
      if (!account) reply(response, 401, { error: 'signedOut' });
      else {
        const [status, result] = await posts[action]!(body, account, session);
        if (status === 200 && (action === 'sign-out' || action === 'delete-account')) setSession(response, web.secure, null);
        reply(response, status, result);
      }
    }
    return true;
  };

  /** Everyone in one home network counts as one, also with IPv6. */
  function addressOf(request: IncomingMessage): string {
    const real = behindProxy ? request.headers['x-real-ip'] : undefined;
    const address = (typeof real === 'string' && real) || request.socket.remoteAddress || '';
    return address.includes(':') ? address.split(':').slice(0, 4).join(':') : address;
  }
}
