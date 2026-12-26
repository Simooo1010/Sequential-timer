import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// A `.btn` without a variant class has no background or border rule and falls back to the
// browser's flat grey button. Every button in the app must name its variant.
const VARIANTS = [
  "btn-primary",
  "btn-ink",
  "btn-ghost",
  "btn-quiet",
  "btn-plain",
  "btn-link",
  "btn-main",
  "btn-hero",
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory()
      ? sourceFiles(path)
      : path.endsWith(".tsx")
        ? [path]
        : [];
  });
}

describe("button styles", () => {
  it("gives every .btn a variant class", () => {
    const missing: string[] = [];
    for (const file of sourceFiles("src")) {
      for (const match of readFileSync(file, "utf8").matchAll(
        /className=(?:"([^"]*)"|\{`([^`]*)`\})/g,
      )) {
        const value = match[1] ?? match[2] ?? "";
        if (
          /(^|\s)btn(\s|$)/.test(value) &&
          !VARIANTS.some((v) => value.includes(v))
        )
          missing.push(`${file}: ${value}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
