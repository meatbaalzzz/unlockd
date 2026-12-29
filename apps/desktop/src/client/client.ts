import type { Connection, DaemonEvent, ErrorCode, Methods } from "./types";

/** How requests travel: through Tauri in the app, or to an invented daemon in the browser. */
export interface Transport {
  /** Starts listening, then answers with the state of things now. Call it once. */
  connect(listener: Listener): Promise<Connection>;
  call(method: string, params: unknown): Promise<unknown>;
  /** Looks for the daemon again, and starts it if nobody else has. */
  retry(): Promise<void>;
  /** The path chosen, or null if the user changed their mind. */
  pick(kind: "file" | "folder", title: string): Promise<string | null>;
  openLink(url: string): Promise<void>;
  copy(text: string): Promise<void>;
}

export interface Listener {
  connection(connection: Connection): void;
  event(event: DaemonEvent): void;
}

export class ApiError extends Error {
  override readonly name = "ApiError";
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.code = code;
  }

  /** Whatever was thrown, as something the screens can explain. */
  static from(thrown: unknown): ApiError {
    if (thrown instanceof ApiError) return thrown;
    if (typeof thrown === "object" && thrown !== null && "code" in thrown && "message" in thrown) {
      return new ApiError(String(thrown.code) as ErrorCode, String(thrown.message));
    }
    return new ApiError("io", thrown instanceof Error ? thrown.message : String(thrown));
  }
}

type Params<M extends keyof Methods> = Methods[M][0] extends void ? [] : [Methods[M][0]];

export class Client {
  readonly transport: Transport;

  constructor(transport: Transport) {
    this.transport = transport;
  }

  /** Rejects only with `ApiError`. */
  async call<M extends keyof Methods>(method: M, ...[params]: Params<M>): Promise<Methods[M][1]> {
    try {
      return (await this.transport.call(method, params ?? {})) as Methods[M][1];
    } catch (thrown) {
      throw ApiError.from(thrown);
    }
  }
}
