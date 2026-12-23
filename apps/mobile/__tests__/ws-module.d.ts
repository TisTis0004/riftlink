declare module "ws" {
  import type { EventEmitter } from "node:events";
  import type { IncomingMessage } from "node:http";
  import type { Duplex } from "node:stream";

  export type RawData = Buffer | ArrayBuffer | Buffer[];

  export interface WsMessageEvent {
    data: unknown;
  }

  export class WebSocket extends EventEmitter {
    static readonly CONNECTING: 0;
    static readonly OPEN: 1;
    static readonly CLOSING: 2;
    static readonly CLOSED: 3;

    readonly readyState: number;
    onopen: ((event: unknown) => void) | null;
    onmessage: ((event: WsMessageEvent) => void) | null;
    onclose: ((event: unknown) => void) | null;
    onerror: ((event: unknown) => void) | null;

    constructor(address: string | URL, options?: Record<string, unknown>);
    send(data: string | Uint8Array | Buffer): void;
    ping(): void;
    close(code?: number, reason?: string): void;
    terminate(): void;

    on(event: "open", listener: () => void): this;
    on(event: "message", listener: (data: RawData, isBinary: boolean) => void): this;
    on(event: "close", listener: (code: number, reason: Buffer) => void): this;
    on(event: "error", listener: (err: Error) => void): this;
    on(event: "pong" | "ping", listener: (data: Buffer) => void): this;
    on(event: string | symbol, listener: (...args: unknown[]) => void): this;
  }

  export namespace WebSocket {
    export type RawData = Buffer | ArrayBuffer | Buffer[];
    export type ClientOptions = Record<string, unknown>;
  }

  export class WebSocketServer extends EventEmitter {
    constructor(options?: Record<string, unknown>);
    handleUpgrade(
      request: IncomingMessage,
      socket: Duplex,
      upgradeHead: Buffer,
      callback: (client: WebSocket, request: IncomingMessage) => void
    ): void;
    close(cb?: (err?: Error) => void): void;
    on(
      event: "connection",
      listener: (socket: WebSocket, request: IncomingMessage) => void
    ): this;
    on(event: string | symbol, listener: (...args: unknown[]) => void): this;
  }

  export default WebSocket;
}
