type AnyObject = Record<string, any>;

/**
 * Converts flattened object with dot notation keys back into nested object
 * and cleans values dynamically:
 * - trims strings
 * - converts "true"/"false" to booleans
 * - converts numeric strings to numbers
 */
export const inputDataClean = (flatObj: AnyObject): AnyObject => {
  const result: AnyObject = {};

  for (const flatKey in flatObj) {
    if (!flatObj.hasOwnProperty(flatKey)) continue;

    let value = flatObj[flatKey];

    // Clean the value
    if (typeof value === "string") {
      value = value.trim();

      if (value.toLowerCase() === "true") value = true;
      else if (value.toLowerCase() === "false") value = false;
      else if (!isNaN(Number(value)) && value !== "") value = Number(value);
    }

    // Split the flat key by dots and build nested object
    const keys = flatKey.split(".");
    let current = result;

    keys.forEach((k, index) => {
      if (index === keys.length - 1) {
        current[k] = value; // assign value at deepest level
      } else {
        if (!current[k] || typeof current[k] !== "object") {
          current[k] = {};
        }
        current = current[k];
      }
    });
  }

  return result;
};
