import { BufferedConnection, Peer, type DataConnection } from 'peerjs';
import type { Bytes, ToGuest, ToHost } from './protocol.ts';
import type { Link } from './room.ts';

/**
 * Connects browsers to each other (WebRTC). PeerJS's public server introduces the players, so it learns the room code
 * and network addresses. The game data goes directly between them, encrypted, or through a relay if one is set up.
 */
const PREFIX = 'nabytek-delivery-';
/** No letters or digits that are easily mixed up. */
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 5;
const WAIT_MS = 20000;

/** These tell a browser its public address. PeerJS's own list also names relay servers, but those no longer exist. */
export const STUN: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
/** An address that returns more servers as JSON, with relays (TURN) among them. Optional; see the README. */
const RELAYS = import.meta.env.VITE_ICE_SERVERS_URL as string | undefined;

/** Without a relay most players can still connect, so its service being down must not stop anyone. */
async function servers(): Promise<RTCIceServer[]> {
  if (!RELAYS) return STUN;
  try {
    const r = await fetch(RELAYS, { signal: AbortSignal.timeout(4000) }), more: unknown = r.ok ? await r.json() : [];
    return Array.isArray(more) ? [...STUN, ...more] : STUN;
  } catch {
    return STUN;
  }
}

/**
 * Sends bytes as they are and the rest as JSON. It takes the place and the name of PeerJS's own JSON format, so a page with
 * an older version of the game can still be told to reload.
 */
class MixedConnection extends BufferedConnection {
  readonly serialization = 'json';

  protected _handleDataMessage({ data }: MessageEvent<ArrayBuffer>) {
    const bytes = new Uint8Array(data);
    if (bytes[0] !== 123) { this.emit('data', bytes); return; } // Not a "{"
    const message = JSON.parse(new TextDecoder().decode(bytes));
    if (message.__peerData?.type === 'close') this.close();
    else this.emit('data', message);
  }

  protected _send(data: object | Bytes) {
    this._bufferedSend((data instanceof Uint8Array ? data : new TextEncoder().encode(JSON.stringify(data))) as unknown as ArrayBuffer);
  }
}

const createPeer = async (id?: string) => {
  const options = { config: { iceServers: await servers() }, serializers: { json: MixedConnection } };
  return id ? new Peer(id, options) : new Peer(options);
};

export const tidyCode = (text: string) => [...text.toUpperCase()].filter((c) => LETTERS.includes(c)).join('').slice(0, CODE_LENGTH);
const newCode = () => [...crypto.getRandomValues(new Uint8Array(CODE_LENGTH))].map((b) => LETTERS[b % LETTERS.length]).join('');

const UNREACHABLE = 'The service that connects players could not be reached. Check your internet connection and try again.';
const explain = (type: string) =>
  type === 'silent' ? 'Your friend\'s page is not answering. Ask them to bring the game to the front, then try again.'
  : type === 'blocked' ? 'Your friend\'s page answered, but your networks block the connection. Try a phone hotspot on one side.'
  : type === 'peer-unavailable' ? 'There is no room with this code. Check it, or ask your friend for a new one.'
  : type === 'browser-incompatible' ? 'This browser cannot connect to other players.' : UNREACHABLE;

function wrap<Out, In>(connection: DataConnection): Link<Out, In> {
  const link: Link<Out, In> = {
    send: (m) => { if (connection.open) void connection.send(m); },
    close: () => connection.close(),
    onMessage: () => {}, onClose: () => {},
  };
  connection.on('data', (m) => link.onMessage(m as In | Bytes));
  connection.on('close', () => link.onClose());
  connection.on('error', () => link.onClose());
  return link;
}

/** Open a room. Resolves once friends can join it. */
export async function openRoom(onJoin: (link: Link<ToGuest, ToHost>) => void): Promise<{ code: string; close(): void }> {
  for (let attempt = 0; ; attempt++) {
    const code = newCode(), peer = await createPeer(PREFIX + code);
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
  const peer = await createPeer();
  try {
    await ready(peer);
    const connection = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
    await new Promise<void>((resolve, reject) => {
      connection.on('open', resolve);
      peer.on('error', (e) => reject(e.type));
      // The other page has answered once its half of the connection is known here.
      const failed = () => reject(connection.peerConnection?.remoteDescription ? 'blocked' : 'silent');
      connection.on('error', failed);
      setTimeout(failed, WAIT_MS);
    });
    const link = wrap<ToHost, ToGuest>(connection), { close } = link;
    link.close = () => { close(); setTimeout(() => peer.destroy(), 300); };
    return link;
  } catch (type) {
    peer.destroy();
    throw new Error(explain(String(type)));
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
