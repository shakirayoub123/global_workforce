import { v7 as uuidv7, validate, version } from 'uuid';

/** New primary key: UUIDv7 (time-sortable, safe to generate on a phone). */
export function newId(): string {
  return uuidv7();
}

/** True if the value is any valid UUID. */
export function isUuid(value: string): boolean {
  return validate(value) && version(value) > 0;
}
