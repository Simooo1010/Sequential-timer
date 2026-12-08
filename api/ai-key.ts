import { handleSealKey, readEnv } from '../src/server/aiServer';

export function POST(request: Request): Promise<Response> {
  return handleSealKey(request, readEnv(process.env));
}
