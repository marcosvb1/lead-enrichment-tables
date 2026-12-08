/** The sentence to show for a failed server call. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    // Zod failures arrive as a JSON list of issues.
    try {
      const issues = JSON.parse(error.message) as { message?: string }[];
      if (Array.isArray(issues) && issues[0]?.message) return issues[0].message;
    } catch {
      // A plain sentence.
    }
    return error.message;
  }
  return "That didn't work. Try again.";
}
