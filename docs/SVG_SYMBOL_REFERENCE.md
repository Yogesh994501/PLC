# PLC GENIUS — SVG Electrical Symbol Reference

All electrical symbols in `@plc-genius/ladder-renderer` are drawn using pure SVG vector geometry (`<line>`, `<path>`, `<rect>`, `<text>`). No emojis or generic UI icons are used for PLC symbols.

## 1. Standard Cell Dimensions (`DEFAULT_LAYOUT_METRICS`)

| Metric | Value | Description |
| :--- | :---: | :--- |
| `gutterWidth` | `68px` | Left rung-number column (`R1`, `R2`, `END`) |
| `leftRailX` | `82px` | Left vertical power rail X coordinate |
| `leadInWidth` | `28px` | Wire lead from left power rail to Column 0 |
| `contactCellWidth` | `128px` | Horizontal slot width for Contact elements |
| `coilCellWidth` | `148px` | Horizontal slot width for Output Coils |
| `instructionCellWidth` | `176px` | Horizontal slot width for Instruction Blocks |
| `rowHeight` | `78px` | Vertical spacing between parallel branch rows / stacked outputs |
| `rungHeaderHeight` | `32px` | Top header strip for rung label and comment |

## 2. Contact Symbols (`ContactSymbol.tsx`)

All contacts share uniform vertical contact plates at `cx ± 12px` spanning `cy ± 13px`, horizontal connecting wires to cell boundaries, device address at `cy - 17px`, symbol name at `cy + 24px`, and optional comment at `cy + 34px`.

| Variant (`contactType`) | Data Attribute | Visual Geometry |
| :--- | :--- | :--- |
| Normally Open (`NO`) | `data-contact-type="NO"` | Two parallel vertical plates `\| \|` |
| Normally Closed (`NC`) | `data-contact-type="NC"` | Two parallel plates + diagonal slash `\|/\|` (`data-symbol-marker="nc-slash"`) |
| Positive Edge (`POSITIVE_EDGE`) | `data-contact-type="POSITIVE_EDGE"` | Parallel plates + crisp upward vector arrow (`data-symbol-marker="pos-edge"`) |
| Negative Edge (`NEGATIVE_EDGE`) | `data-contact-type="NEGATIVE_EDGE"` | Parallel plates + crisp downward vector arrow (`data-symbol-marker="neg-edge"`) |

## 3. Coil Symbols (`CoilSymbol.tsx`)

All coils share quadratic Bézier parenthesis arcs spanning `cy ± 13px` with wire terminations at `cx ± 18px`.

| Variant (`coilType`) | Data Attribute | Visual Geometry |
| :--- | :--- | :--- |
| Normal Coil (`NORMAL`) | `data-coil-type="NORMAL"` | Open arcs `( )` |
| Set Coil (`SET`) | `data-coil-type="SET"` | Arcs with centered `S` (`data-symbol-marker="coil-mod-set"`) |
| Reset Coil (`RESET`) | `data-coil-type="RESET"` | Arcs with centered `R` (`data-symbol-marker="coil-mod-reset"`) |
| Negated Coil (`NEGATED`) | `data-coil-type="NEGATED"` | Arcs with centered `/` (`data-symbol-marker="coil-mod-negated"`) |

## 4. Instruction Blocks (`InstructionSymbol.tsx`)

Instructions render as `boxW × 44px` structured rectangular blocks (`boxW = max(118, slotWidth - 26)`) with:
- Top header strip (`17px` tall) displaying the instruction `opcode` on the left and a short category badge on the right (`TMR`, `CNT`, `CMP`, `MATH`, `MOV`, `SHF`, `CONV`, `FB`).
- Body row displaying device address / primary operands (`IN:addr`, `PT:preset`, etc.).
- Optional external live value readout below the block (e.g., `3.2s / 5.0s` for active timers or `CV 4 / 10` for counters).

Supported universal categories:
`TIMER`, `COUNTER`, `COMPARE`, `ARITHMETIC`, `MOVE`, `SHIFT`, `DATA_CONVERSION`, `FUNCTION_BLOCK`.

## 5. Interactive & Diagnostic States

Every symbol supports:
- **Selection** (`data-selected="true"`): Highlighted outline and soft backdrop.
- **Hover**: Subtle hover tint without shifting layout geometry.
- **Disabled Rung**: Reduced opacity (`0.45`–`0.48`) and `[DISABLED]` rung badge.
- **Energized Power Flow** (`data-energized="true"`): Emerald wire/fill highlighting driven strictly by external `ExternalPowerFlowState`.
- **Missing Device** (`data-missing-device="true"`): High-contrast red border and `MISSING DEV` label without crashing the layout.
- **Accessibility**: `role="button"`, `tabIndex={0}`, `aria-label`, `aria-pressed`, and keyboard Enter/Space activation.
