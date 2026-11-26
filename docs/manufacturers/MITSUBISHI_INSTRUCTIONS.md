# Mitsubishi FX5U Instruction Catalogue

Reference: *MELSEC iQ-F FX5 Programming Manual (Instructions, Standard Functions/Function Blocks) — JY997D55701*.

## Verified Supported Instructions

### 1. Basic Logic & Pulse Contacts
| Mnemonic | Width | Operands | Universal Model Mapping | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `LD` | BIT | `s` | Contact (`NO`) at rung/branch start | Loads normally-open bit contact |
| `LDI` | BIT | `s` | Contact (`NC`) at rung/branch start | Loads normally-closed bit contact |
| `AND` | BIT | `s` | Series Contact (`NO`) | Series logical AND |
| `ANI` | BIT | `s` | Series Contact (`NC`) | Series inverted AND |
| `OR` | BIT | `s` | Parallel Contact (`NO`) | Parallel logical OR |
| `ORI` | BIT | `s` | Parallel Contact (`NC`) | Parallel inverted OR |
| `LDP` / `ANDP` / `ORP` | BIT | `s` | Contact (`POSITIVE_EDGE`) | Rising-edge 1-scan pulse (OFF → ON) |
| `LDF` / `ANDF` / `ORF` | BIT | `s` | Contact (`NEGATIVE_EDGE`) | Falling-edge 1-scan pulse (ON → OFF) |
| `OUT` | BIT | `d` | Coil (`NORMAL`) | Energizes writable bit coil |
| `SET` | BIT | `d` | Coil (`SET`) | Latches bit coil ON |
| `RST` | MIXED | `d` | Coil (`RESET`) | Resets bit, timer (`T`), counter (`C`), or clears word register |
| `INV` | BIT | — | Logical inversion | Inverts current power-flow result |

### 2. Timers & Counters
| Mnemonic | Width | Operands | Universal Mapping | FX5U Rules |
| :--- | :--- | :--- | :--- | :--- |
| `OUT T` | 16-BIT | `T<n>`, `PT` (`K`/`H`/`D`/`R`/`W`/`Z`) | Instruction `TIMER` (`TON`) | `PT >= 0`. Default low-speed time base is 100 ms (`K50` = 5.0 s). |
| `RST T` | BIT+WORD | `T<n>` | Coil (`RESET`) on `T<n>` | Clears timer elapsed value and completion bit. |
| `OUT C` | 16-BIT | `C<n>`, `PV` (`K`/`H`/`D`/`R`/`W`/`Z`) | Instruction `COUNTER` (`CTU`) | `PV >= 1`. 16-bit counters (`C0`–`C255`); 32-bit counters use `LC`. |
| `RST C` | BIT+WORD | `C<n>` | Coil (`RESET`) on `C<n>` | Clears counter current value and completion bit. |

### 3. Data Operations
| Mnemonic | Width | Operands | Notes |
| :--- | :--- | :--- | :--- |
| `MOV` | 16-BIT | `s`, `d` | Copies 16-bit word from `s` to `d`. |
| `DMOV` | 32-BIT | `s`, `d` | Copies 32-bit double word `(s, s+1)` → `(d, d+1)`. Validator enforces `d+1` in range. |
| `FMOV` | 16-BIT | `s`, `d`, `n` | Fills `n` consecutive destination words starting at `d` with value `s`. |
| `BMOV` | 16-BIT | `s`, `d`, `n` | Copies block of `n` consecutive words from `s..s+n-1` to `d..d+n-1`. |
| `XCH` | 16-BIT | `d1`, `d2` | Exchanges 16-bit contents of writable registers `d1` and `d2`. |

### 4. Arithmetic Operations
| Mnemonic | Width | Operands | FX5U Rules & Safety Validation |
| :--- | :--- | :--- | :--- |
| `ADD` | 16-BIT | `s1`, `s2`, `d` | Signed 16-bit addition: `d = s1 + s2`. |
| `SUB` | 16-BIT | `s1`, `s2`, `d` | Signed 16-bit subtraction: `d = s1 - s2`. |
| `MUL` | 16→32-BIT | `s1`, `s2`, `d` | Writes 32-bit product into **`(d, d+1)`** (`d` = low word, `d+1` = high word). |
| `DIV` | 16-BIT | `s1`, `s2`, `d` | Writes quotient to `d` and remainder to `d+1`. **Dividing by constant `K0` is an error (`FX5U-DIV-BY-ZERO-CONST`); unguarded register divisor emits warning (`FX5U-DIV-BY-ZERO-UNGUARDED`).** |
| `INC` | 16-BIT | `d` | Increments 16-bit register `d` by 1. |
| `DEC` | 16-BIT | `d` | Decrements 16-bit register `d` by 1. |

### 5. Comparison Contacts
- `LD=`, `LD>`, `LD<`, `LD>=`, `LD<>` (initial comparison contacts)
- `AND=`, `AND>`, `AND<`, `AND>=`, `AND<>` (series comparison contacts)
- `OR=`, `OR>`, `OR<` (parallel comparison contacts)

Each takes 2 word/constant operands (`s1`, `s2`) and evaluates signed 16-bit comparison.

### 6. Bit Shift Operations
- `SFTL s d n1 n2` — Bit shift left (`n2 <= n1` enforced by `FX5U-SHIFT-COUNT-EXCEEDS-LEN`).
- `SFTR s d n1 n2` — Bit shift right (`n2 <= n1` enforced by `FX5U-SHIFT-COUNT-EXCEEDS-LEN`).

## Explicitly Unsupported Instructions (Reported, Never Silently Dropped)

Any universal ladder instruction outside the verified list above — including floating-point (`E+`/`EMOV`), PID loops (`PID`), high-speed positioning (`DRVI`/`DRVA`/`PLSY`), serial/Ethernet communication instructions (`RS2`/`SP.SOCOPEN`), SFC step instructions, and custom Structured Text function blocks — is explicitly flagged with `FX5U-INST-UNSUPPORTED` during validation and surfaced in the GX Works3 Compatibility Report.
