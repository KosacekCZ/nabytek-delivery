import { Peer, type DataConnection } from 'peerjs';
import type { ToGuest, ToHost } from './protocol.ts';
import type { Link } from './room.ts';

/**
 * Connects browsers to each other (WebRTC), with PeerJS's default public servers. They introduce the players, so they
 * learn the room code and network addresses, and relay the encrypted game data where a direct connection fails.
 */
const PREFIX = 'nabytek-delivery-';
/** No letters or digits that are easily mixed up. */
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 5;
const WAIT_MS = 15000;

export const tidyCode = (text: string) => [...text.toUpperCase()].filter((c) => LETTERS.includes(c)).join('').slice(0, CODE_LENGTH);
const newCode = () => [...crypto.getRandomValues(new Uint8Array(CODE_LENGTH))].map((b) => LETTERS[b % LETTERS.length]).join('');

const UNREACHABLE = 'The service that connects players could not be reached. Check your internet connection and try again.';
const explain = (type: string) =>
  type === 'peer-unavailable' ? 'There is no room with this code. Check it, or ask your friend for a new one.'
  : type === 'browser-incompatible' ? 'This browser cannot connect to other players.' : UNREACHABLE;

function wrap<Out, In>(connection: DataConnection): Link<Out, In> {
  const link: Link<Out, In> = {
    send: (m) => { if (connection.open) void connection.send(m); },
    close: () => connection.close(),
    onMessage: () => {}, onClose: () => {},
  };
  connection.on('data', (m) => link.onMessage(m as In));
  connection.on('close', () => link.onClose());
  connection.on('error', () => link.onClose());
  return link;
}

/** Open a room. Resolves once friends can join it. */
export async function openRoom(onJoin: (link: Link<ToGuest, ToHost>) => void): Promise<{ code: string; close(): void }> {
  for (let attempt = 0; ; attempt++) {
    const code = newCode(), peer = new Peer(PREFIX + code);
    try {
      await ready(peer);
    } catch (type) {
      peer.destroy();
      if (type === 'unavailable-id' && attempt < 3) continue; // Someone has this code.
      throw new Error(explain(String(type)));
    }
    peer.on('connection', (c) => c.on('open', () => onJoin(wrap(c))));
    keepListed(peer);
    return { code, close: () => peer.destroy() };
  }
}

export async function joinRoom(code: string): Promise<Link<ToHost, ToGuest>> {
  const peer = new Peer();
  try {
    await ready(peer);
    const connection = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
    await new Promise<void>((resolve, reject) => {
      connection.on('open', resolve);
      peer.on('error', (e) => reject(e.type));
      setTimeout(() => reject('blocked'), WAIT_MS);
    });
    const link = wrap<ToHost, ToGuest>(connection), { close } = link;
    link.close = () => { close(); setTimeout(() => peer.destroy(), 300); };
    return link;
  } catch (type) {
    peer.destroy();
    throw new Error(type === 'blocked' ? 'No connection to your friend\'s computer. A firewall or a strict network may be in the way; another network, such as a phone hotspot, may work.' : explain(String(type)));
  }
}

const ready = (peer: Peer) => new Promise<void>((resolve, reject) => {
  peer.on('open', () => resolve());
  peer.on('error', (e) => reject(e.type));
  setTimeout(() => reject('timeout'), WAIT_MS);
});

/** The service drops idle listings. Players already connected are not affected, but new ones could not join. */
function keepListed(peer: Peer) {
  peer.on('disconnected', () => setTimeout(() => { if (!peer.destroyed) peer.reconnect(); }, 2000));
}
