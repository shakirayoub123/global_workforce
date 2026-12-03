import { isWorkerPlaceholderEmail } from '@workforce/validators';

/** Workers have no real email (their account uses a placeholder): show a label instead. */
export function shownEmail(email: string): string {
  return isWorkerPlaceholderEmail(email) ? 'Worker account' : email;
}
