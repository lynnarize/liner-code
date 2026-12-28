/** Validate author input once, before putting a definition in a scene. */
function checkObject(value: object, label: string) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`Expected an object for ${label}`);
  }
}

function checkFields(value: object, allowed: readonly string[], label: string) {
  checkObject(value, label);
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      throw new TypeError(`Unknown ${label} field "${key}"`);
    }
  }
}

function checkDefinition(value: object, allowed: readonly string[], label: string) {
  checkFields(value, allowed, label);
  if ("name" in value && typeof value.name !== "string") {
    throw new TypeError(`Expected a name string for ${label}`);
  }
}

function checkNumber(value: number, label: string, min = -Infinity, max = Infinity) {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new RangeError(`Invalid ${label}: ${value}`);
  }
  return value;
}

export { checkObject, checkFields, checkDefinition, checkNumber };
