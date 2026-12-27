import { isRangeField } from "@kvickchart/core";

/** Compares plain values, arrays, and typed arrays by content, and functions by identity. */
export function sameValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (typeof left !== "object" || typeof right !== "object" || !left || !right) return false;
  if (Object.getPrototypeOf(left) !== Object.getPrototypeOf(right)) return false;
  if (left instanceof Date) return left.getTime() === (right as Date).getTime();
  const keys = Reflect.ownKeys(left);
  return keys.length === Reflect.ownKeys(right).length && keys.every((key) =>
    Reflect.getOwnPropertyDescriptor(right, key) !== undefined && sameValue(Reflect.get(left, key), Reflect.get(right, key)));
}

type Columns = Readonly<Record<string, unknown>>;
const isColumns = (value: unknown): value is Columns =>
  typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype;

/** Whether an object with one array per field was only written again around the same arrays. */
export function sameColumns(previous: unknown, next: unknown): boolean {
  if (!isColumns(previous) || !isColumns(next)) return false;
  const names = Object.keys(next);
  return names.length === Object.keys(previous).length && names.every((name) =>
    name in previous && (Object.is(previous[name], next[name]) ||
      (isRangeField(next[name]) && sameValue(previous[name], next[name]))));
}

/** Whether new rows or columns hold the same values, judged by their length, first, middle, and last. */
export function repeatsData(previous: unknown, next: unknown): boolean {
  if (isColumns(previous) && isColumns(next)) {
    const names = Object.keys(next);
    return names.length > 0 && names.every((name) =>
      Object.is(previous[name], next[name]) || repeatsList(previous[name], next[name]) ||
      (isRangeField(next[name]) && sameValue(previous[name], next[name])));
  }
  return repeatsList(previous, next);
}

function repeatsList(previous: unknown, next: unknown): boolean {
  if (!isList(previous) || !isList(next)) return false;
  const { length } = next;
  return length > 0 && previous.length === length &&
    [0, length >> 1, length - 1].every((index) => sameValue(previous[index], next[index]));
}

const isList = (value: unknown): value is ArrayLike<unknown> =>
  Array.isArray(value) || (ArrayBuffer.isView(value) && "length" in value);
