/** A problem with the input files that a person has to fix. Nothing is written when one is thrown. */
export class IngestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IngestError";
  }
}
