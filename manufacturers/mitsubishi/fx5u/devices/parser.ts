import type {
  FX5UDeviceCode,
  ParsedFX5UDevice,
} from '../../shared/types.ts';
import {
  FX5U_DEVICE_CATALOGUE,
  getSpecialRelayDefinition,
} from './catalogue.ts';

/**
 * Longest-prefix-first matching so SM/SB/SW are checked before S/B/W.
 */
const DEVICE_PREFIX_ORDER: FX5UDeviceCode[] = [
  'SM',
  'SB',
  'SW',
  'X',
  'Y',
  'M',
  'L',
  'F',
  'T',
  'C',
  'D',
  'Z',
  'B',
  'W',
  'R',
  'K',
  'H',
];

function formatNumberInRadix(value: number, radix: 'octal' | 'decimal' | 'hexadecimal'): string {
  if (radix === 'octal') return value.toString(8);
  if (radix === 'hexadecimal') return value.toString(16).toUpperCase();
  return String(value);
}

/**
 * Parses and validates a Mitsubishi MELSEC iQ-F FX5U device address or constant.
 * Enforces strict octal (X, Y), decimal (M, L, F, SM, T, C, D, Z, R, K),
 * and hexadecimal (B, W, SB, SW, H) addressing rules with documented FX5U ranges.
 *
 * Also recognizes optional index-register suffix (e.g., D10Z0) on indexable devices.
 */
export function parseFX5UDeviceAddress(rawInput: string): ParsedFX5UDevice {
  const raw = rawInput ?? '';
  const trimmed = raw.trim().toUpperCase();

  if (!trimmed) {
    return {
      valid: false,
      raw,
      normalized: '',
      withinDefaultRange: false,
      withinConfigurableRange: false,
      errorCode: 'FX5U-DEV-EMPTY',
      errorMessage: 'Device address is empty.',
      suggestion: 'Enter a documented FX5U device address such as X0, Y0, M0, SM402, T0, C0, D0, or K10.',
    };
  }

  // Detect optional index register suffix (e.g., D10Z0, M0Z1) when base device is not Z, K, or H
  let basePart = trimmed;
  let indexRegister: string | undefined;
  const indexMatch = /^([A-Z]+[0-9A-F]+)(Z\d+)$/.exec(trimmed);
  if (indexMatch && !trimmed.startsWith('Z') && !trimmed.startsWith('K') && !trimmed.startsWith('H')) {
    basePart = indexMatch[1];
    indexRegister = indexMatch[2];
    const zNum = Number.parseInt(indexRegister.slice(1), 10);
    if (Number.isNaN(zNum) || zNum < 0 || zNum > 19) {
      return {
        valid: false,
        raw,
        normalized: trimmed,
        withinDefaultRange: false,
        withinConfigurableRange: false,
        errorCode: 'FX5U-DEV-INDEX-RANGE',
        errorMessage: `Index register "${indexRegister}" on "${raw}" is outside FX5U range Z0–Z19.`,
        suggestion: 'Use a valid FX5U index register between Z0 and Z19.',
      };
    }
  }

  const matchedCode = DEVICE_PREFIX_ORDER.find((prefix) => {
    if (!basePart.startsWith(prefix)) return false;
    const remainder = basePart.slice(prefix.length);
    return remainder.length > 0;
  });

  if (!matchedCode) {
    return {
      valid: false,
      raw,
      normalized: trimmed,
      withinDefaultRange: false,
      withinConfigurableRange: false,
      errorCode: 'FX5U-DEV-UNKNOWN-FAMILY',
      errorMessage: `Unrecognized Mitsubishi FX5U device prefix in "${raw}".`,
      suggestion:
        'Use a supported FX5U device family: X, Y, M, L, F, SM, T, C, D, Z, B, W, SB, SW, R, K, or H.',
    };
  }

  const spec = FX5U_DEVICE_CATALOGUE[matchedCode];
  const numericText = basePart.slice(matchedCode.length);

  // Validate syntax strictly according to radix
  let numericValue: number;
  if (spec.radix === 'octal') {
    if (!/^[0-7]+$/.test(numericText)) {
      return {
        valid: false,
        raw,
        normalized: trimmed,
        code: matchedCode,
        numericText,
        radix: spec.radix,
        spec,
        withinDefaultRange: false,
        withinConfigurableRange: false,
        errorCode: 'FX5U-DEV-INVALID-OCTAL',
        errorMessage: `Device "${raw}" violates FX5U OCTAL addressing for ${matchedCode} devices (digits 8 and 9 are invalid).`,
        suggestion: `Use octal digits 0–7 only (e.g., ${matchedCode}0–${matchedCode}7, ${matchedCode}10–${matchedCode}17).`,
      };
    }
    numericValue = Number.parseInt(numericText, 8);
  } else if (spec.radix === 'hexadecimal') {
    if (!/^[0-9A-F]+$/.test(numericText)) {
      return {
        valid: false,
        raw,
        normalized: trimmed,
        code: matchedCode,
        numericText,
        radix: spec.radix,
        spec,
        withinDefaultRange: false,
        withinConfigurableRange: false,
        errorCode: 'FX5U-DEV-INVALID-HEX',
        errorMessage: `Device "${raw}" violates FX5U HEXADECIMAL addressing for ${matchedCode} devices.`,
        suggestion: `Use hexadecimal digits 0–9 and A–F only (e.g., ${spec.exampleAddresses.slice(0, 3).join(', ')}).`,
      };
    }
    numericValue = Number.parseInt(numericText, 16);
  } else {
    const decimalPattern = spec.allowNegative ? /^-?\d+$/ : /^\d+$/;
    if (!decimalPattern.test(numericText)) {
      return {
        valid: false,
        raw,
        normalized: trimmed,
        code: matchedCode,
        numericText,
        radix: spec.radix,
        spec,
        withinDefaultRange: false,
        withinConfigurableRange: false,
        errorCode: 'FX5U-DEV-INVALID-DECIMAL',
        errorMessage: `Device "${raw}" violates FX5U DECIMAL addressing for ${matchedCode} devices.`,
        suggestion: `Use decimal digits only (e.g., ${spec.exampleAddresses.slice(0, 3).join(', ')}).`,
      };
    }
    numericValue = Number.parseInt(numericText, 10);
  }

  const maxAllowed = spec.configurableMax ?? spec.defaultMax;
  const minAllowed =
    matchedCode === 'K' ? -2147483648 : spec.defaultMin;

  const withinDefaultRange =
    numericValue >= spec.defaultMin && numericValue <= spec.defaultMax;
  const withinConfigurableRange =
    numericValue >= minAllowed && numericValue <= maxAllowed;

  if (!withinConfigurableRange) {
    const minFormatted = formatNumberInRadix(spec.defaultMin, spec.radix);
    const maxFormatted = formatNumberInRadix(maxAllowed, spec.radix);
    return {
      valid: false,
      raw,
      normalized: trimmed,
      code: matchedCode,
      numericText,
      numericValue,
      radix: spec.radix,
      indexRegister,
      spec,
      withinDefaultRange: false,
      withinConfigurableRange: false,
      errorCode: 'FX5U-DEV-OUT-OF-RANGE',
      errorMessage: `Device "${raw}" exceeds the documented FX5U ${matchedCode} range (${matchedCode}${minFormatted}–${matchedCode}${maxFormatted}).`,
      suggestion: `Select an address within ${matchedCode}${minFormatted}–${matchedCode}${formatNumberInRadix(spec.defaultMax, spec.radix)} (FX5U default allocation).`,
    };
  }

  const normalized = indexRegister ? `${basePart}${indexRegister}` : basePart;
  const specialRelay = matchedCode === 'SM' ? getSpecialRelayDefinition(basePart) : undefined;

  return {
    valid: true,
    raw,
    normalized,
    code: matchedCode,
    numericText,
    numericValue,
    radix: spec.radix,
    indexRegister,
    spec,
    specialRelay,
    withinDefaultRange,
    withinConfigurableRange,
  };
}

export function isBitCompatibleFX5UDevice(parsed: ParsedFX5UDevice): boolean {
  if (!parsed.valid || !parsed.spec) return false;
  return parsed.spec.bitWordClass === 'BIT' || parsed.spec.bitWordClass === 'BIT_AND_WORD';
}

export function isWordCompatibleFX5UDevice(parsed: ParsedFX5UDevice): boolean {
  if (!parsed.valid || !parsed.spec) return false;
  return (
    parsed.spec.bitWordClass === 'WORD' ||
    parsed.spec.bitWordClass === 'BIT_AND_WORD' ||
    parsed.spec.bitWordClass === 'CONSTANT'
  );
}

export function isWritableFX5UDevice(parsed: ParsedFX5UDevice): boolean {
  if (!parsed.valid || !parsed.spec) return false;
  if (parsed.spec.accessMode === 'READ_ONLY') return false;
  if (parsed.specialRelay && parsed.specialRelay.accessMode === 'READ_ONLY') return false;
  return true;
}
