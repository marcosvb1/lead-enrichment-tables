/** A refusal with the HTTP status the API answers and a sentence to show. */
export class AppError extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const notFound = () => new AppError(404, "That table doesn't exist or isn't shared with you.");
