/** RFC 7807 problem details, as returned by every Settle API on error. */
export interface Problem {
  type?: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
}

export class ApiError extends Error {
  readonly status: number | undefined;
  readonly problem: Problem | undefined;

  constructor(status: number | undefined, problem: Problem | undefined, fallback: string) {
    super(problem?.detail ?? problem?.title ?? fallback);
    this.name = "ApiError";
    this.status = status;
    this.problem = problem;
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const title = error.problem?.title;
    return title && title !== error.message ? `${title}: ${error.message}` : error.message;
  }
  return error instanceof Error ? error.message : String(error);
}
