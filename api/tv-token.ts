import { handleTvStatus, handleTvToken, readTvEnv } from '../src/server/tvToken.js';

declare const process: { env: Record<string, string | undefined> };

export function GET(): Response {
  return handleTvStatus(readTvEnv(process.env));
}

export function POST(request: Request): Promise<Response> {
  return handleTvToken(request, readTvEnv(process.env));
}
