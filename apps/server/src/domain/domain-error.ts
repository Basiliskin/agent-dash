/** A rule of the task model was broken, such as starting a card that is not Ready. */
export class DomainError extends Error {
  override readonly name = 'DomainError';
}
