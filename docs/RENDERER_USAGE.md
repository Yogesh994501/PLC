# PLC GENIUS — Universal Ladder Renderer Usage Guide

## 1. Interactive Viewport Usage (`LadderRenderer`)

Use `LadderRenderer` in web or desktop React applications to get built-in zoom, pointer panning, hover feedback, selection callbacks, and large-network virtualization:

```tsx
import { useState } from 'react';
import {
  LadderRenderer,
  computeFitToContentTransform,
  createMotorControlRendererDemo,
} from '@plc-genius/ladder-renderer';

export function DiagramViewer() {
  const project = createMotorControlRendererDemo();
  const network = project.programs[0].networks[0];

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 16, y: 16 });
  const [selectedRungId, setSelectedRungId] = useState<string | null>(network.rungs[0].id);
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);

  return (
    <LadderRenderer
      network={network}
      display={{
        theme: 'engineering',
        showGrid: true,
        showDeviceLabels: true,
        showComments: true,
        showRightRail: true,
      }}
      selection={{ selectedRungId, selectedElementId }}
      zoom={zoom}
      panX={pan.x}
      panY={pan.y}
      onZoomChange={setZoom}
      onPanChange={(x, y) => setPan({ x, y })}
      onSelectRung={(id) => {
        setSelectedRungId(id);
        setSelectedElementId(null);
      }}
      onSelectElement={(rungId, elementId) => {
        setSelectedRungId(rungId);
        setSelectedElementId(elementId);
      }}
    />
  );
}
```

## 2. Pure SVG / Static Export Usage (`LadderDiagramSvg`)

For server-side rendering, SVG file export, or unit testing without DOM layout dependencies:

```tsx
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LadderDiagramSvg, createMotorControlRendererDemo } from '@plc-genius/ladder-renderer';

const project = createMotorControlRendererDemo();
const svgMarkup = renderToStaticMarkup(
  React.createElement(LadderDiagramSvg, {
    network: project.programs[0].networks[0],
    display: {
      theme: 'modern',
      showGrid: true,
      showDeviceLabels: true,
      showComments: true,
      showRightRail: true,
    },
  })
);
```

## 3. Supplying External Power-Flow State

The renderer never runs PLC simulation internally. Pass an `ExternalPowerFlowState` object from your simulator or live PLC monitor:

```tsx
<LadderRenderer
  network={network}
  powerFlow={{
    active: true,
    energizedRungIds: { rung_motor_latch: true },
    energizedElementIds: { el_motor_hold: true, el_motor_coil: true },
    liveTimerValues: { TMR_DWELL: { elapsed: '2.5s', preset: '5.0s', done: false } },
  }}
  /* ... */
/>
```

## 4. Fit-to-Screen Integration

Call `computeFitToContentTransform(layout, containerWidth, containerHeight, padding)` using the `onLayoutComputed` callback to calculate deterministic zoom and pan offsets that frame the full diagram inside any viewport.

## 5. Web Preview Page

Inside PLC GENIUS, open the **Renderer Preview** tab in the top navigation bar to explore:
- **Mitsubishi FX5U — Basic Motor Control** (Phase 2 universal model)
- **Universal Multi-Branch & Timer/Counter Demo** (3 series contacts, 2 parallel/nested branches, `TON`, `CTU`, `SET`/`RESET`)
- **Invalid Graph Diagnostics** network verifying safe error display on broken connectivity graphs
