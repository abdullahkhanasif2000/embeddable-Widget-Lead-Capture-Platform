// One error type for everything the API reports to a client.
export class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
export const notFound = (what, id) => new HttpError(404, 'not_found', `${what} ${id} was not found.`);
