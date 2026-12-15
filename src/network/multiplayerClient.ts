import type {
  ChatChannel,
  ClientToServerMessage,
  NetworkPlayerState,
  ServerToClientMessage,
} from '../shared/multiplayer.ts';

export type ServerMessageListener = (msg: ServerToClientMessage) => void;
export type ConnectionStateListener = (connected: boolean, selfId: string | null) => void;

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<ServerMessageListener>();
  private connListeners = new Set<ConnectionStateListener>();
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private disposed = false;
  private selfId: string | null = null;
  private connected = false;
  private lastJoinPayload: NetworkPlayerState | null = null;

  public connect(initialPlayer: NetworkPlayerState): void {
    this.lastJoinPayload = initialPlayer;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      if (this.ws.readyState === WebSocket.OPEN) {
        this.send({ type: 'join_world', player: initialPlayer });
      }
      return;
    }
    this.openSocket();
  }

  private openSocket(): void {
    if (this.disposed) return;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;

    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      if (this.disposed) {
        ws.close();
        return;
      }
      this.connected = true;
      this.startHeartbeat();
      if (this.lastJoinPayload) {
        this.send({ type: 'join_world', player: this.lastJoinPayload });
      }
      this.emitConnectionState();
    };

    ws.onmessage = (ev) => {
      if (this.disposed) return;
      let parsed: ServerToClientMessage;
      try {
        parsed = JSON.parse(String(ev.data)) as ServerToClientMessage;
      } catch {
        return;
      }
      if (parsed.type === 'world_init') {
        this.selfId = parsed.selfId;
        this.emitConnectionState();
      }
      for (const listener of this.listeners) {
        listener(parsed);
      }
    };

    ws.onclose = () => {
      this.stopHeartbeat();
      this.ws = null;
      this.connected = false;
      this.emitConnectionState();
      this.scheduleReconnect();
    };

    ws.onerror = () => {
      // onclose handles reconnect cleanly
    };
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.send({ type: 'ping', t: Date.now() });
      }
    }, 25000);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.disposed || this.reconnectTimer !== null) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, 1800);
  }

  private emitConnectionState(): void {
    for (const cb of this.connListeners) {
      cb(this.connected, this.selfId);
    }
  }

  public isConnected(): boolean {
    return this.connected && this.ws?.readyState === WebSocket.OPEN;
  }

  public getSelfId(): string | null {
    return this.selfId;
  }

  public onMessage(listener: ServerMessageListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public onConnectionChange(listener: ConnectionStateListener): () => void {
    this.connListeners.add(listener);
    listener(this.connected, this.selfId);
    return () => {
      this.connListeners.delete(listener);
    };
  }

  public send(msg: ClientToServerMessage): void {
    if (msg.type === 'join_world' || msg.type === 'player_state') {
      this.lastJoinPayload = msg.player;
    }
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify(msg));
  }

  public sendSwitchMap(mapId: string, x: number, y: number, z: number, yaw: number): void {
    if (this.lastJoinPayload) {
      this.lastJoinPayload = { ...this.lastJoinPayload, mapId, x, y, z, yaw };
    }
    this.send({ type: 'switch_map', mapId, x, y, z, yaw });
  }

  public sendChat(channel: ChatChannel, text: string, isGm?: boolean): void {
    const trimmed = text.trim();
    if (!trimmed) return;
    this.send({ type: 'chat_send', channel, text: trimmed, ...(isGm ? { isGm: true } : {}) });
  }

  public disconnect(): void {
    this.stopHeartbeat();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.lastJoinPayload = null;
    this.selfId = null;
    this.connected = false;
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      sock.onopen = null;
      sock.onmessage = null;
      sock.onerror = null;
      sock.onclose = null;
      try {
        sock.close();
      } catch {
        // Ignore close errors during sign-out
      }
    }
    this.emitConnectionState();
  }

  public dispose(): void {
    this.disposed = true;
    this.disconnect();
    this.listeners.clear();
    this.connListeners.clear();
  }
}
