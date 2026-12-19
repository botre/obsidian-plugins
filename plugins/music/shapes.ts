/** Reads the chord shapes saved in the plugin's data, keeping only whole numbers that are not negative. */
export function readShapes(data: unknown): Record<string, number> {
  const shapes = typeof data === "object" && data !== null ? Reflect.get(data, "shapes") : undefined;
  if (typeof shapes !== "object" || shapes === null) return {};
  return Object.fromEntries(
    Object.entries(shapes).filter(
      (entry): entry is [string, number] =>
        typeof entry[1] === "number" && Number.isInteger(entry[1]) && entry[1] >= 0,
    ),
  );
}
