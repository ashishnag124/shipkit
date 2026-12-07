// An error whose message is plain words, safe to show the person as-is.
export class PlainError extends Error {
  constructor(message, options) {
    super(message, options);
    this.plain = true;
  }
}
