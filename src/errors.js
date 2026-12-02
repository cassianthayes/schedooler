export function message(error) {
  return error instanceof Error ? error.message : String(error);
}
