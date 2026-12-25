/**
 * Manual WebRTC signaling. Each exchange contains one complete ICE description
 * so a guest needs one invitation and the host needs one reply. The optional
 * public STUN server discovers addresses. Gameplay runs over data channels.
 */
const VERSION = 1;
const MAX_CODE = 32000;
const MAX_MESSAGE = 256000;
const ICE_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }];

export function encode(id, description) {
  return btoa(JSON.stringify({ version: VERSION, id, type: description.type, sdp: description.sdp }))
    .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function decode(value, type) {
  const input = typeof value === 'string' ? value.trim() : '';
  const kind = type === 'offer' ? 'invite' : 'reply';
  const code = /^https?:\/\//i.test(input) ? new URLSearchParams(new URL(input).hash.slice(1)).get(kind) ?? '' : input;
  if (code.length === 0 || code.length > MAX_CODE || !/^[A-Za-z0-9_-]+$/.test(code)) {
    throw new Error('Code incomplet ou invalide.');
  }
  let token;
  try {
    token = JSON.parse(atob(code.replaceAll('-', '+').replaceAll('_', '/')));
  } catch {
    throw new Error('Ce texte ne contient pas un code Coinche valide.');
  }
  if (token?.version !== VERSION || token.type !== type || typeof token.sdp !== 'string'
      || !token.sdp.startsWith('v=0') || typeof token.id !== 'string'
      || !/^[\da-f-]{36}$/i.test(token.id)) {
    throw new Error(type === 'offer' ? 'Collez une invitation de l’hôte.' : 'Collez la réponse de votre invité.');
  }
  return token;
}

function waitForIce(peer) {
  if (peer.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      peer.removeEventListener('icegatheringstatechange', changed);
      peer.removeEventListener('signalingstatechange', changed);
      if (peer.signalingState === 'closed') reject(new Error('Connexion annulée.'));
      else resolve();
    };
    const changed = () => {
      if (peer.iceGatheringState === 'complete' || peer.signalingState === 'closed') done();
    };
    // A STUN server that drops requests must not leave the interface stuck.
    // Existing host/STUN candidates are usable even if discovery times out.
    const timer = setTimeout(done, 10000);
    peer.addEventListener('icegatheringstatechange', changed);
    peer.addEventListener('signalingstatechange', changed);
  });
}

export class Link {
  constructor({ onOpen, onMessage, onClose }) {
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('Ce navigateur ne prend pas en charge WebRTC.');
    }
    this.peer = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.channel = null;
    this.closed = false;
    this.onClose = onClose;
    this.connectionTimer = null;
    this.peer.addEventListener('connectionstatechange', () => {
      if (this.peer.connectionState === 'connected') clearTimeout(this.connectionTimer);
      if (this.peer.connectionState === 'failed') this.close('Connexion directe impossible sur ce réseau.');
      if (this.peer.connectionState === 'disconnected') {
        clearTimeout(this.connectionTimer);
        // Wi-Fi transitions can recover. Allow that before requiring a new code.
        this.connectionTimer = setTimeout(() => this.close('Connexion interrompue.'), 12000);
      }
    });
    this.attach = channel => {
      if (this.channel || channel.label !== 'coinche') {
        channel.close();
        return;
      }
      this.channel = channel;
      channel.addEventListener('open', () => {
        clearTimeout(this.connectionTimer);
        onOpen();
      });
      channel.addEventListener('message', ({ data }) => {
        if (typeof data !== 'string' || data.length > MAX_MESSAGE) {
          this.close('Message réseau trop volumineux.');
          return;
        }
        let message;
        try {
          message = JSON.parse(data);
        } catch {
          this.close('Message réseau illisible.');
          return;
        }
        if (message && typeof message === 'object' && !Array.isArray(message)) onMessage(message);
      });
      channel.addEventListener('close', () => this.close('Connexion fermée.'));
      channel.addEventListener('error', () => this.close('Erreur du canal de jeu.'));
    };
    this.peer.addEventListener('datachannel', ({ channel }) => this.attach(channel));
  }

  async makeOffer() {
    this.id = globalThis.crypto.randomUUID();
    this.attach(this.peer.createDataChannel('coinche'));
    await this.peer.setLocalDescription(await this.peer.createOffer());
    return this.localCode();
  }

  async makeAnswer(code) {
    const { id, type, sdp } = decode(code, 'offer');
    this.id = id;
    await this.peer.setRemoteDescription({ type, sdp });
    await this.peer.setLocalDescription(await this.peer.createAnswer());
    const answer = await this.localCode();
    this.expectConnection(300000);
    return answer;
  }

  async accept(code) {
    const { id, type, sdp } = decode(code, 'answer');
    if (id !== this.id || this.peer.signalingState !== 'have-local-offer') {
      throw new Error('Cette réponse ne correspond pas à l’invitation affichée.');
    }
    await this.peer.setRemoteDescription({ type, sdp });
    this.expectConnection();
  }

  async localCode() {
    await waitForIce(this.peer);
    if (this.closed || !this.peer.localDescription?.sdp.includes('a=candidate:')) {
      throw new Error('Aucune adresse disponible pour établir une connexion directe.');
    }
    return encode(this.id, this.peer.localDescription);
  }

  expectConnection(delay = 90000) {
    if (this.channel?.readyState === 'open') return;
    clearTimeout(this.connectionTimer);
    this.connectionTimer = setTimeout(() => this.close('Connexion impossible. Vérifiez que les deux onglets sont ouverts.'), delay);
  }

  send(message) {
    if (this.channel?.readyState !== 'open') return false;
    try {
      const payload = JSON.stringify(message);
      if (payload.length > MAX_MESSAGE || this.channel.bufferedAmount > MAX_MESSAGE * 2) {
        this.close('Le canal de jeu ne parvient pas à suivre.');
        return false;
      }
      this.channel.send(payload);
      return true;
    } catch {
      this.close('Impossible d’envoyer le message.');
      return false;
    }
  }

  close(reason) {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.connectionTimer);
    this.channel?.close();
    this.peer.close();
    this.onClose(reason);
  }
}
