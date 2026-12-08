/**
 * AI planning ("Describe it, get a tape"). The user supplies their own Groq
 * key. The key stays on this device only: it is never synced, exported or
 * logged. A request is sent only after an explicit user action.
 */
import { LIMITS, type DraftActivity } from "../../domain/schema";

export const AI_PROVIDER = "Groq";
export const AI_MODEL = "openai/gpt-oss-120b";
export const AI_ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";
const KEY_STORAGE = "sequential.ai.groqKey";

export interface KeyStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function loadKey(store: KeyStore = localStorage): string | null {
  try {
    return store.getItem(KEY_STORAGE);
  } catch {
    return null;
  }
}
export function saveKey(key: string, store: KeyStore = localStorage): void {
  store.setItem(KEY_STORAGE, key.trim());
}
export function removeKey(store: KeyStore = localStorage): void {
  store.removeItem(KEY_STORAGE);
}

export type AiErrorCode = "auth" | "rate" | "network" | "invalid";
export class AiError extends Error {
  constructor(readonly code: AiErrorCode) {
    super(code);
  }
}

const SYSTEM_PROMPT = `You turn a description of a work session into a timed plan.
Reply with JSON only: {"title": string, "activities": [{"name": string, "kind": "work"|"break", "minutes": number}]}.
Use short activity names in the user's language. Use whole minutes from 1 to 1440. At most ${LIMITS.maxActivities} activities.`;

export function buildRequestBody(description: string): string {
  return JSON.stringify({
    model: AI_MODEL,
    temperature: 0.3,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: description },
    ],
  });
}

export interface AiPlan {
  title: string;
  activities: DraftActivity[];
}

/** Validates the model's JSON. Never executes it; drops nothing silently. */
export function parsePlan(content: string, newId: () => string): AiPlan {
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    throw new AiError("invalid");
  }
  if (typeof raw !== "object" || raw === null) throw new AiError("invalid");
  const obj = raw as { title?: unknown; activities?: unknown };
  if (
    !Array.isArray(obj.activities) ||
    obj.activities.length === 0 ||
    obj.activities.length > LIMITS.maxActivities
  ) {
    throw new AiError("invalid");
  }
  const clean = (v: unknown) =>
    typeof v === "string"
      ? v
          // eslint-disable-next-line no-control-regex
          .replace(/[\u0000-\u001f\u007f]/g, " ")
          .trim()
          .slice(0, LIMITS.maxNameLength)
      : "";
  const activities = obj.activities.map((item: unknown): DraftActivity => {
    const a = (item ?? {}) as {
      name?: unknown;
      kind?: unknown;
      minutes?: unknown;
    };
    const name = clean(a.name);
    const minutes = typeof a.minutes === "number" ? Math.round(a.minutes) : NaN;
    if (!name || !Number.isFinite(minutes)) throw new AiError("invalid");
    const seconds = Math.min(
      LIMITS.maxDurationSeconds,
      Math.max(60, minutes * 60),
    );
    return {
      id: newId(),
      name,
      kind: a.kind === "break" ? "break" : "work",
      durationSeconds: seconds,
    };
  });
  return { title: clean(obj.title), activities };
}

export async function generatePlan(
  description: string,
  key: string,
  newId: () => string,
  fetchImpl: typeof fetch = fetch,
): Promise<AiPlan> {
  let res: Response;
  try {
    res = await fetchImpl(AI_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: buildRequestBody(description),
    });
  } catch {
    throw new AiError("network");
  }
  if (res.status === 401 || res.status === 403) throw new AiError("auth");
  if (res.status === 429) throw new AiError("rate");
  if (!res.ok) throw new AiError("network");
  const data = (await res.json().catch(() => null)) as {
    choices?: { message?: { content?: string } }[];
  } | null;
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string") throw new AiError("invalid");
  return parsePlan(content, newId);
}
