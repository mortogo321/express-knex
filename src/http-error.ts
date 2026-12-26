/** An error that the user may see. Express marks its own ones with "expose", too. */
export class HttpError extends Error {
  readonly status: number;
  readonly expose = true;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
