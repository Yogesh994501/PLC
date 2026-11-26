# Mitsubishi FX5U Device Catalogue & Addressing Rules

Reference: *MELSEC iQ-F FX5 Programming Manual (Program Design) — JY997D55401*.

## Device Family Matrix

| Code | Device Name | Radix | Default FX5U Range | Parameter-Configurable Max | Bit/Word Class | Access | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `X` | Input Relay | **Octal** | `X0` – `X1777` | Hardware I/O dependent | BIT | Read-Only | Digits `8` and `9` are illegal (`X8`, `X19` rejected). |
| `Y` | Output Relay | **Octal** | `Y0` – `Y1777` | Hardware I/O dependent | BIT | Read/Write | Digits `8` and `9` are illegal (`Y8`, `Y9` rejected). |
| `M` | Internal Relay | Decimal | `M0` – `M7679` | `M32767` (GX Works3 CPU Params) | BIT | Read/Write | Extended points above `M7679` emit an allocation warning. |
| `L` | Latch Relay | Decimal | `L0` – `L7679` | `L32767` (CPU Params) | BIT | Read/Write | Battery/EEPROM-backed retentive bit relays. |
| `F` | Annunciator Relay | Decimal | `F0` – `F127` | `F32767` (CPU Params) | BIT | Read/Write | Fault/alarm annunciator flags. |
| `SM` | Special Relay | Decimal | `SM0` – `SM9999` | Fixed system area | BIT | Mostly Read-Only | System status/control relays (e.g., `SM400`, `SM402`). |
| `T` | Timer | Decimal | `T0` – `T511` | Parameter configurable | BIT + WORD | Read/Write | Contact (`T0`) = completion bit; word (`T0`) = current value. Low-speed default base = 100 ms. |
| `C` | 16-Bit Counter | Decimal | `C0` – `C255` | Parameter configurable | BIT + WORD | Read/Write | 16-bit counters (`C0`–`C255`). 32-bit counters use `LC` devices on FX5U. |
| `D` | Data Register | Decimal | `D0` – `D7999` | Parameter configurable | WORD | Read/Write | 16-bit signed integer; 32-bit ops occupy `(D, D+1)`. |
| `Z` | Index Register | Decimal | `Z0` – `Z19` | Fixed | WORD | Read/Write | Supports index modification (e.g. `D100Z0`). |
| `B` | Link Relay | **Hexadecimal** | `B0` – `BFF` | Parameter configurable | BIT | Read/Write | Used for CC-Link / network bit exchange. |
| `W` | Link Register | **Hexadecimal** | `W0` – `WFF` | Parameter configurable | WORD | Read/Write | Used for CC-Link / network word exchange. |
| `SB` | Link Special Relay | **Hexadecimal** | `SB0` – `SB1FF` | Fixed | BIT | Mostly Read-Only | Network diagnostic bit relays. |
| `SW` | Link Special Register | **Hexadecimal** | `SW0` – `SW1FF` | Fixed | WORD | Mostly Read-Only | Network diagnostic word registers. |
| `R` | File Register | Decimal | `R0` – `R32767` | CPU/SD memory dependent | WORD | Read/Write | Extended non-volatile word storage. |
| `K` | Decimal Constant | Decimal | `-2147483648` to `2147483647` | Signed 16/32-bit | CONSTANT | Read-Only | Prefix `K` (e.g., `K0`, `K50`, `K-100`). |
| `H` | Hexadecimal Constant | **Hexadecimal** | `H0` – `HFFFFFFFF` | 16/32-bit hex | CONSTANT | Read-Only | Prefix `H` (e.g., `H00FF`). |

## Special Relay Focus: `SM402`

`SM402` is the FX5U **Initial Pulse Special Relay** (replacing legacy FX3U `M8002`):

- **Behavior**: Turns **ON for ONLY the first scan** after the CPU transitions from `STOP → RUN`. It turns **OFF automatically on scan 2** and remains OFF for the rest of normal execution.
- **Difference from Ordinary `M` Relays**: Ordinary internal relays (`M0`, `M1`, ...) are controlled by user logic (`OUT`, `SET`, `RST`). `SM402` is managed exclusively by the FX5U CPU firmware.
- **Recommended Usage**:
  - Loading startup setpoints via `MOV` (e.g. `LD SM402` → `MOV K100 D0`).
  - Initializing retentive/startup state via `SET` or `RST` (e.g. `SET M0`, `RST M10`).
- **Prohibited Usage** (enforced by PLC GENIUS FX5U Validator):
  - **Never write to `SM402`** with `OUT`, `SET`, or `RST` (`FX5U-SM402-WRITE-PROHIBITED` error).
  - **Never assume `SM402` stays continuously ON** — driving a non-latched `OUT` coil from `SM402` triggers an `FX5U-SM402-NONLATCH-COIL` warning because the coil will drop out on scan 2. Use `SM400` if Always-ON behavior is required.

## Generic Rules vs. CPU / Firmware-Specific Restrictions

- **Generic FX5U Architecture Rules**: Radix (`X`/`Y` octal; `B`/`W`/`SB`/`SW`/`H` hex; all others decimal), read-only protection of `X` and `SM402`, 16-bit vs 32-bit consecutive word footprint (`(d, d+1)`).
- **CPU / Parameter-Dependent Limits**: Physical `X`/`Y` point count depends on the specific base unit (`FX5U-32MR/ES`, `64MR/ES`, `80MR/ES`) and expansion modules. Expanded `M`, `L`, `F`, `D`, `T`, `C`, `B`, `W`, and `R` allocations must be configured in **GX Works3 → CPU Parameters → Memory/Device Setting → Device/Label Memory Area Setting**.
