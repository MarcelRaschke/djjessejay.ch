// Minimaler JSON-Schema-Validator (Draft 2020-12 Subset) fuer die
// Gateway-Protokoll-v1-Schemata in docs/protocol-v1/schemas/.
// Abhaengigkeitsfrei, damit die Contract-Tests ohne ajv/jsonschema-Installation
// laufen. Unterstuetzt genau die in den Schemata verwendeten Keywords: type
// (inkl. Typ-Array), enum, const, required, properties, additionalProperties,
// oneOf, allOf, $ref (aufloest relativ zur referenzierenden Datei), minimum,
// maximum, exclusiveMinimum, minLength, maxItems, uniqueItems,
// patternProperties, items. $schema, $id, title und default werden ignoriert.

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

export function createValidator(entrySchemaPath) {
  const cache = new Map();
  let currentErrors = [];

  function loadFile(absPath) {
    if (!cache.has(absPath)) {
      cache.set(absPath, JSON.parse(readFileSync(absPath, "utf8")));
    }
    return cache.get(absPath);
  }

  function typeOf(value) {
    if (value === null) return "null";
    if (Array.isArray(value)) return "array";
    if (Number.isInteger(value)) return "integer";
    const t = typeof value;
    if (t === "number" || t === "string" || t === "boolean") return t;
    if (t === "object") return "object";
    return "null";
  }

  function matchType(value, type) {
    const actual = typeOf(value);
    if (type === "integer") return actual === "integer";
    if (type === "number") return actual === "number" || actual === "integer";
    return actual === type;
  }

  function validateAgainst(schema, value, path, baseFile) {
    if (typeof schema === "boolean") return schema;
    if (!schema || typeof schema !== "object") return true;

    if (schema.$ref) {
      const targetFile = resolve(dirname(baseFile), schema.$ref);
      const target = loadFile(targetFile);
      return validateAgainst(target, value, path, targetFile);
    }

    if (schema.allOf) {
      for (const sub of schema.allOf) {
        if (!validateAgainst(sub, value, path, baseFile)) return false;
      }
    }

    if (schema.oneOf) {
      let matches = 0;
      for (const sub of schema.oneOf) {
        const saved = currentErrors;
        currentErrors = [];
        if (validateAgainst(sub, value, path, baseFile)) matches += 1;
        currentErrors = saved;
      }
      if (matches !== 1) {
        currentErrors.push(`${path}: oneOf matched ${matches} branches (expected 1)`);
        return false;
      }
    }

    if (schema.type !== undefined) {
      const types = Array.isArray(schema.type) ? schema.type : [schema.type];
      if (!types.some((t) => matchType(value, t))) {
        currentErrors.push(`${path}: expected type ${JSON.stringify(schema.type)}, got ${typeOf(value)}`);
        return false;
      }
    }

    if (schema.enum !== undefined && !schema.enum.some((c) => JSON.stringify(c) === JSON.stringify(value))) {
      currentErrors.push(`${path}: ${JSON.stringify(value)} not in enum`);
      return false;
    }

    if (schema.const !== undefined && JSON.stringify(schema.const) !== JSON.stringify(value)) {
      currentErrors.push(`${path}: expected const ${JSON.stringify(schema.const)}`);
      return false;
    }

    if (typeof value === "number") {
      if (schema.minimum !== undefined && value < schema.minimum) {
        currentErrors.push(`${path}: ${value} < minimum ${schema.minimum}`);
        return false;
      }
      if (schema.maximum !== undefined && value > schema.maximum) {
        currentErrors.push(`${path}: ${value} > maximum ${schema.maximum}`);
        return false;
      }
      if (schema.exclusiveMinimum !== undefined && !(value > schema.exclusiveMinimum)) {
        currentErrors.push(`${path}: ${value} not > exclusiveMinimum ${schema.exclusiveMinimum}`);
        return false;
      }
    }

    if (typeof value === "string" && schema.minLength !== undefined && value.length < schema.minLength) {
      currentErrors.push(`${path}: string shorter than minLength ${schema.minLength}`);
      return false;
    }

    if (Array.isArray(value)) {
      if (schema.minItems !== undefined && value.length < schema.minItems) {
        currentErrors.push(`${path}: fewer than minItems ${schema.minItems}`);
        return false;
      }
      if (schema.maxItems !== undefined && value.length > schema.maxItems) {
        currentErrors.push(`${path}: more than maxItems ${schema.maxItems}`);
        return false;
      }
      if (schema.uniqueItems) {
        const seen = new Set();
        for (const item of value) {
          const k = JSON.stringify(item);
          if (seen.has(k)) {
            currentErrors.push(`${path}: duplicate array item ${k}`);
            return false;
          }
          seen.add(k);
        }
      }
      if (schema.items !== undefined) {
        for (let i = 0; i < value.length; i++) {
          if (!validateAgainst(schema.items, value[i], `${path}[${i}]`, baseFile)) return false;
        }
      }
    }

    if (value && typeof value === "object" && !Array.isArray(value)) {
      if (schema.required) {
        for (const key of schema.required) {
          if (!(key in value)) {
            currentErrors.push(`${path}: missing required property "${key}"`);
            return false;
          }
        }
      }
      const props = schema.properties || {};
      const patterns = schema.patternProperties ? Object.keys(schema.patternProperties) : [];
      for (const key of Object.keys(value)) {
        if (props[key] !== undefined) {
          if (!validateAgainst(props[key], value[key], `${path}.${key}`, baseFile)) return false;
        } else {
          let matched = false;
          for (const pattern of patterns) {
            if (new RegExp(pattern).test(key)) {
              matched = true;
              if (!validateAgainst(schema.patternProperties[pattern], value[key], `${path}.${key}`, baseFile)) return false;
            }
          }
          if (!matched && schema.additionalProperties === false) {
            currentErrors.push(`${path}: unexpected property "${key}"`);
            return false;
          }
        }
      }
    }

    return true;
  }

  const api = {
    lastErrors: [],
    validate(message) {
      currentErrors = [];
      const rootFile = resolve(entrySchemaPath);
      const root = loadFile(rootFile);
      const ok = validateAgainst(root, message, "$", rootFile);
      api.lastErrors = currentErrors.slice();
      return ok;
    }
  };
  return api;
}
