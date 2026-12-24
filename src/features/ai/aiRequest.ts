/**
 * Provider request, shared by the browser and the server functions. No
 * imports: the Vercel functions load it directly as an ES module.
 */
export const MAX_ACTIVITIES = 100; // Same as LIMITS.maxActivities.
export const AI_PROVIDER = 'Groq';
export const AI_MODEL = 'openai/gpt-oss-120b';
export const AI_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';

const SYSTEM_PROMPT = `You turn a description of a work session into a timed plan.
Reply with JSON only: {"title": string, "activities": [{"name": string, "kind": "work"|"break", "minutes": number}]}.
Use short activity names in the user's language. Use whole minutes from 1 to 1440. At most ${MAX_ACTIVITIES} activities.`;

export function buildRequestBody(description: string): string {
  return JSON.stringify({
    model: AI_MODEL,
    temperature: 0.3,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: description },
    ],
  });
}
