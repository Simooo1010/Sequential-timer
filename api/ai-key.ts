import { handleSealKey, readEnv } from '../src/server/aiServer';

declare const process: { env: Record<string, string | undefined> };

export function POST(request: Request): Promise<Response> {
  return handleSealKey(request, readEnv(process.env));
}
