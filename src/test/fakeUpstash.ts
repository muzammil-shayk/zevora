// Test-only stand-in for the Upstash REST API on 127.0.0.1.
// POST / with a JSON command array answers {"result": ...}; POST /pipeline with an array of
// commands answers [{"result": ...}, ...]. Wrong token answers 401. No real Redis involved.
import http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface SeenCommand {
  command: string[];
  token: string;
}

type Value = string | string[] | Map<string, string>;
type Result = string | number | null | Result[];

export class FakeUpstash {
  readonly values = new Map<string, Value>();
  readonly expiresAt = new Map<string, number>();
  readonly seen: SeenCommand[] = [];
  readonly failCommands = new Set<string>();
  // Answer every request this many ms late (0 = at once), to test client timeouts.
  delayMs = 0;
  // Real SCAN may return a key more than once; true makes every SCAN reply list each key twice.
  scanRepeats = false;
  private readonly server: http.Server;
  private readonly token: string;

  constructor(token: string) {
    this.token = token;
    this.server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk: Buffer) => {
        body += chunk.toString('utf-8');
      });
      req.on('end', () => {
        if (this.delayMs > 0) setTimeout(() => this.answer(req, res, body), this.delayMs);
        else this.answer(req, res, body);
      });
    });
  }

  private answer(req: http.IncomingMessage, res: http.ServerResponse, body: string): void {
    if (res.destroyed) return;
    res.setHeader('Content-Type', 'application/json');
    const auth = req.headers.authorization ?? '';
    const token = auth.replace(/^Bearer /, '');
    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      res.statusCode = 400;
      res.end(JSON.stringify({ error: 'bad json' }));
      return;
    }
    const isPipeline = req.url === '/pipeline';
    const commands = (isPipeline ? parsed : [parsed]) as unknown[];
    for (const c of commands) this.seen.push({ command: (c as unknown[]).map(String), token });
    if (auth !== `Bearer ${this.token}`) {
      res.statusCode = 401;
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }
    if (commands.some((c) => this.failCommands.has(String((c as unknown[])[0]).toUpperCase()))) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: 'temporary failure' }));
      return;
    }
    try {
      const results = commands.map((c) => ({ result: this.run((c as unknown[]).map(String)) }));
      res.end(JSON.stringify(isPipeline ? results : results[0]));
    } catch (err) {
      res.statusCode = 400;
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'error' }));
    }
  }

  private live(key: string): Value | undefined {
    const exp = this.expiresAt.get(key);
    if (exp !== undefined && exp <= Date.now()) {
      this.values.delete(key);
      this.expiresAt.delete(key);
    }
    return this.values.get(key);
  }

  private str(key: string): string | null {
    const v = this.live(key);
    if (v === undefined) return null;
    if (typeof v !== 'string') throw new Error('WRONGTYPE');
    return v;
  }

  list(key: string): string[] {
    const v = this.live(key);
    if (v === undefined) return [];
    if (!Array.isArray(v)) throw new Error('WRONGTYPE');
    return v;
  }

  private hash(key: string, create: boolean): Map<string, string> | null {
    const v = this.live(key);
    if (v === undefined) {
      if (!create) return null;
      const h = new Map<string, string>();
      this.values.set(key, h);
      return h;
    }
    if (!(v instanceof Map)) throw new Error('WRONGTYPE');
    return v;
  }

  private run(cmd: string[]): Result {
    const [name, ...args] = cmd;
    switch (name?.toUpperCase()) {
      case 'GET':
        return this.str(args[0] ?? '');
      case 'MGET':
        return args.map((k) => this.str(k));
      case 'SET': {
        const [key = '', value = '', ...opts] = args;
        const upper = opts.map((o) => o.toUpperCase());
        if (upper.includes('NX') && this.live(key) !== undefined) return null;
        this.values.set(key, value);
        this.expiresAt.delete(key);
        const ex = upper.indexOf('EX');
        if (ex >= 0) this.expiresAt.set(key, Date.now() + Number(opts[ex + 1]) * 1000);
        return 'OK';
      }
      case 'INCR': {
        const key = args[0] ?? '';
        const next = Number(this.str(key) ?? '0') + 1;
        this.values.set(key, String(next));
        return next;
      }
      case 'EXPIRE': {
        const [key = '', seconds = '0', ...opts] = args;
        if (this.live(key) === undefined) return 0;
        if (opts.some((o) => o.toUpperCase() === 'NX') && this.expiresAt.has(key)) return 0;
        this.expiresAt.set(key, Date.now() + Number(seconds) * 1000);
        return 1;
      }
      case 'PTTL': {
        const key = args[0] ?? '';
        if (this.live(key) === undefined) return -2;
        const exp = this.expiresAt.get(key);
        return exp === undefined ? -1 : exp - Date.now();
      }
      case 'SCAN': {
        const match = args[args.findIndex((a) => a.toUpperCase() === 'MATCH') + 1] ?? '*';
        const re = new RegExp(`^${match.split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
        const found = [...this.values.keys()].filter((k) => this.live(k) !== undefined && re.test(k));
        return ['0', this.scanRepeats ? [...found, ...found] : found];
      }
      case 'HSET': {
        const h = this.hash(args[0] ?? '', true);
        let added = 0;
        for (let i = 1; i + 1 < args.length; i += 2) {
          if (!h?.has(args[i] ?? '')) added += 1;
          h?.set(args[i] ?? '', args[i + 1] ?? '');
        }
        return added;
      }
      case 'HSETNX': {
        const h = this.hash(args[0] ?? '', true);
        if (h?.has(args[1] ?? '')) return 0;
        h?.set(args[1] ?? '', args[2] ?? '');
        return 1;
      }
      case 'LPUSH': {
        const key = args[0] ?? '';
        const items = [...this.list(key)];
        for (const item of args.slice(1)) items.unshift(item);
        this.values.set(key, items);
        return items.length;
      }
      case 'DEL': {
        let removed = 0;
        for (const k of args) {
          if (this.live(k) !== undefined) removed += 1;
          this.values.delete(k);
          this.expiresAt.delete(k);
        }
        return removed;
      }
      case 'HDEL': {
        const h = this.hash(args[0] ?? '', false);
        let removed = 0;
        for (const f of args.slice(1)) if (h?.delete(f)) removed += 1;
        return removed;
      }
      case 'HGET':
        return this.hash(args[0] ?? '', false)?.get(args[1] ?? '') ?? null;
      case 'HGETALL':
        return [...(this.hash(args[0] ?? '', false) ?? new Map<string, string>()).entries()].flat();
      default:
        throw new Error(`unsupported ${name}`);
    }
  }

  async start(): Promise<string> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    const { port } = this.server.address() as AddressInfo;
    return `http://127.0.0.1:${port}`;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  reset(): void {
    this.values.clear();
    this.expiresAt.clear();
    this.seen.length = 0;
    this.failCommands.clear();
    this.delayMs = 0;
    this.scanRepeats = false;
  }
}
