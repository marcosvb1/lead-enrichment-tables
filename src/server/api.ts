import { env } from "cloudflare:workers";
import { getEveryAppUser } from "@every-app/sdk/server";
import { ZodError } from "zod";
import type { Member } from "./access";
import { AppError } from "./errors";

/**
 * Runs an API handler as the member the Gateway signed in (a person in the
 * browser or a personal access token), turning refusals into JSON.
 */
export async function asMember(request: Request, handler: (user: Member) => Promise<Response>): Promise<Response> {
  const user = await getEveryAppUser(request, env);
  if (!user) return Response.json({ error: "Sign in through your Gateway." }, { status: 401 });
  try {
    return await handler(user);
  } catch (error) {
    if (error instanceof AppError) return Response.json({ error: error.message }, { status: error.status });
    if (error instanceof ZodError) return Response.json({ error: error.issues[0]?.message ?? "Invalid request." }, { status: 400 });
    if (error instanceof SyntaxError) return Response.json({ error: "Send a JSON body." }, { status: 400 });
    throw error;
  }
}

/** The JSON body of a write; only JSON is accepted, so a cross-site form can't post. */
export async function jsonBody(request: Request): Promise<unknown> {
  if (!request.headers.get("content-type")?.includes("application/json")) {
    throw new AppError(400, "Send a JSON body.");
  }
  return request.json();
}
