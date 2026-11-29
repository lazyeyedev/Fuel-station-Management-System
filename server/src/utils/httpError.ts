/** An error whose message is safe to show to the user, with the HTTP status to send. */
export class HttpError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
