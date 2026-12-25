import { decode, encode } from './link.js';

const MAX_TABLE_BYTES = 96000;
const BASE64 = /^[A-Za-z0-9_-]+$/;

export function pairingLink(base, key, token) {
  const url = new URL(base);
  url.hash = new URLSearchParams({ [key]: token }).toString();
  return url.href;
}

function toBase64(bytes) {
  // Avoid spreading a network-sized buffer onto the JavaScript call stack.
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function fromBase64(value) {
  return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), char => char.charCodeAt(0));
}

export async function packTable(invites) {
  // The offers share much of their SDP. Compress their decoded data together
  // instead of sending three bulky Base64 strings through the group chat.
  const offers = invites.map(({ seat, code }) => [seat, decode(code, 'offer')]);
  const data = new TextEncoder().encode(JSON.stringify(offers));
  const compressed = typeof CompressionStream !== 'undefined';
  const bytes = compressed
    ? new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer())
    : data;
  return (compressed ? 'z' : 'u') + toBase64(bytes);
}

export async function unpackTable(token) {
  if (typeof token !== 'string' || token.length > MAX_TABLE_BYTES || !/^[zu]$/.test(token[0])
      || !BASE64.test(token.slice(1))) throw new Error('Lien de table invalide.');
  let offers;
  try {
    const bytes = fromBase64(token.slice(1));
    let stream = new Blob([bytes]).stream();
    if (token[0] === 'z') stream = stream.pipeThrough(new DecompressionStream('deflate'));
    const reader = stream.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let length = 0;
    let json = '';
    // Bound the decoded size before parsing an invitation received from chat.
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_TABLE_BYTES) {
        await reader.cancel();
        throw new Error('Lien trop volumineux.');
      }
      json += decoder.decode(value, { stream: true });
    }
    offers = JSON.parse(json + decoder.decode());
  } catch {
    throw new Error('Ce lien de table ne peut pas être lu.');
  }
  if (!Array.isArray(offers) || offers.length < 1 || offers.length > 3) throw new Error('Lien de table invalide.');
  const seats = new Set();
  const ids = new Set();
  return offers.map(entry => {
    if (!Array.isArray(entry) || entry.length !== 2) throw new Error('Place invalide dans le lien.');
    const [seat, description] = entry;
    if (![1, 2, 3].includes(seat) || seats.has(seat) || !description
        || description.version !== 1 || description.type !== 'offer' || ids.has(description.id)) {
      throw new Error('Place invalide dans le lien.');
    }
    const code = encode(description.id, description);
    decode(code, 'offer');
    seats.add(seat);
    ids.add(description.id);
    return { seat, code };
  });
}
