import { handlePlan, readEnv } from '../src/server/aiServer';

export function POST(request: Request): Promise<Response> {
  return handlePlan(request, readEnv(process.env));
}
