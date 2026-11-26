import { PLCProject } from './types';

export function createPaintSprayFX5UProject(): PLCProject {
  const now = new Date().toISOString();
  const programs: PLCProject['programs'] = [
    {
      id: 'prog-main',
      name: 'MAIN_CONTROL',
      programType: 'MAIN',
      networks: [
        {
          id: 'net-spray',
          name: 'Paint_Spray_Sequence',
          description: 'Automatic conveyor & 5-second paint spraying station with emergency stop interlock',
          rungs: [
            {
              id: 'rung-0',
              number: 0,
              title: 'System Run Seal-In Latch',
              comment:
                'Pressing Start (X0) latches System Run (M0). Stops immediately on Stop PB (X3) or E-Stop Trip (X1). Note: Hardwired safety relay is mandatory for physical E-Stop compliance.',
              inputNodes: [
                {
                  id: 'par-0',
                  nodeType: 'parallel',
                  branches: [
                    [
                      {
                        id: 'node-x0',
                        nodeType: 'element',
                        element: {
                          id: 'el-x0',
                          kind: 'contact',
                          contactType: 'NO',
                          address: 'X0',
                          symbol: 'START_PB',
                          comment: 'Cycle Start Pushbutton (NO)',
                        },
                      },
                    ],
                    [
                      {
                        id: 'node-m0-seal',
                        nodeType: 'element',
                        element: {
                          id: 'el-m0-seal',
                          kind: 'contact',
                          contactType: 'NO',
                          address: 'M0',
                          symbol: 'SYS_RUN',
                          comment: 'System Running Seal-In',
                        },
                      },
                    ],
                  ],
                },
                {
                  id: 'node-x1-estop',
                  nodeType: 'element',
                  element: {
                    id: 'el-x1-estop',
                    kind: 'contact',
                    contactType: 'NC',
                    address: 'X1',
                    symbol: 'ESTOP_TRIP',
                    comment: 'Emergency Stop Trip Signal (OFF=Safe, ON=Tripped)',
                  },
                },
                {
                  id: 'node-x3-stop',
                  nodeType: 'element',
                  element: {
                    id: 'el-x3-stop',
                    kind: 'contact',
                    contactType: 'NC',
                    address: 'X3',
                    symbol: 'STOP_PB',
                    comment: 'Normal Cycle Stop Pushbutton',
                  },
                },
              ],
              outputs: [
                {
                  id: 'el-m0-out',
                  kind: 'coil',
                  coilType: 'OUT',
                  address: 'M0',
                  symbol: 'SYS_RUN',
                  comment: 'Master System Running Flag',
                },
              ],
            },
            {
              id: 'rung-1',
              number: 1,
              title: 'Object Detection & Spray Cycle Latch',
              comment:
                'When an object reaches the photoelectric sensor (X2 rising edge) during System Run, latch Spray Cycle (M1) until Timer T0 completes.',
              inputNodes: [
                {
                  id: 'node-m0-r1',
                  nodeType: 'element',
                  element: {
                    id: 'el-m0-r1',
                    kind: 'contact',
                    contactType: 'NO',
                    address: 'M0',
                    symbol: 'SYS_RUN',
                  },
                },
                {
                  id: 'par-1',
                  nodeType: 'parallel',
                  branches: [
                    [
                      {
                        id: 'node-x2-edge',
                        nodeType: 'element',
                        element: {
                          id: 'el-x2-edge',
                          kind: 'contact',
                          contactType: 'POS_EDGE',
                          address: 'X2',
                          symbol: 'OBJ_SENSOR',
                          comment: 'Object Present Photoelectric Sensor (Rising Edge)',
                        },
                      },
                    ],
                    [
                      {
                        id: 'node-m1-seal',
                        nodeType: 'element',
                        element: {
                          id: 'el-m1-seal',
                          kind: 'contact',
                          contactType: 'NO',
                          address: 'M1',
                          symbol: 'SPRAY_CYCL',
                        },
                      },
                    ],
                  ],
                },
                {
                  id: 'node-t0-nc',
                  nodeType: 'element',
                  element: {
                    id: 'el-t0-nc',
                    kind: 'contact',
                    contactType: 'NC',
                    address: 'T0',
                    symbol: 'SPRAY_TMR',
                    comment: 'Unlatches spray cycle when 5.0s timer expires',
                  },
                },
              ],
              outputs: [
                {
                  id: 'el-m1-out',
                  kind: 'coil',
                  coilType: 'OUT',
                  address: 'M1',
                  symbol: 'SPRAY_CYCL',
                  comment: 'Active Paint Spraying Cycle Relay',
                },
              ],
            },
            {
              id: 'rung-2',
              number: 2,
              title: 'Conveyor Belt Motor Drive',
              comment:
                'Runs conveyor motor (Y0) whenever System Run (M0) is active and Spray Cycle (M1) is NOT active. Automatically restarts after spraying finishes.',
              inputNodes: [
                {
                  id: 'node-m0-r2',
                  nodeType: 'element',
                  element: {
                    id: 'el-m0-r2',
                    kind: 'contact',
                    contactType: 'NO',
                    address: 'M0',
                    symbol: 'SYS_RUN',
                  },
                },
                {
                  id: 'node-m1-nc-r2',
                  nodeType: 'element',
                  element: {
                    id: 'el-m1-nc-r2',
                    kind: 'contact',
                    contactType: 'NC',
                    address: 'M1',
                    symbol: 'SPRAY_CYCL',
                    comment: 'Interlock: halt conveyor during paint spray',
                  },
                },
              ],
              outputs: [
                {
                  id: 'el-y0-out',
                  kind: 'coil',
                  coilType: 'OUT',
                  address: 'Y0',
                  symbol: 'CONVEYOR_MTR',
                  comment: 'Main Conveyor Motor Contactor',
                },
              ],
            },
            {
              id: 'rung-3',
              number: 3,
              title: 'Paint Spray Valve & 5-Second Dwell Timer',
              comment:
                'Energizes spray solenoid valve (Y1) and runs 100ms timer T0 for K50 (5.0 seconds) while Spray Cycle (M1) is active.',
              inputNodes: [
                {
                  id: 'node-m0-r3',
                  nodeType: 'element',
                  element: {
                    id: 'el-m0-r3',
                    kind: 'contact',
                    contactType: 'NO',
                    address: 'M0',
                    symbol: 'SYS_RUN',
                  },
                },
                {
                  id: 'node-m1-r3',
                  nodeType: 'element',
                  element: {
                    id: 'el-m1-r3',
                    kind: 'contact',
                    contactType: 'NO',
                    address: 'M1',
                    symbol: 'SPRAY_CYCL',
                  },
                },
              ],
              outputs: [
                {
                  id: 'el-y1-out',
                  kind: 'coil',
                  coilType: 'OUT',
                  address: 'Y1',
                  symbol: 'SPRAY_VALVE',
                  comment: 'Pneumatic Paint Spray Solenoid Valve',
                },
                {
                  id: 'el-t0-inst',
                  kind: 'instruction',
                  op: 'TON',
                  address: 'T0',
                  symbol: 'SPRAY_TMR',
                  comment: '5.0s Spray Duration Timer (50 × 100ms)',
                  params: {
                    target: 'T0',
                    presetOrSrcA: 'K50',
                    timebaseMs: 100,
                  },
                },
              ],
            },
            {
              id: 'rung-4',
              number: 4,
              title: 'Completed Part Batch Counter',
              comment:
                'Increments counter C0 on each completed spray cycle (T0 rising edge) up to batch preset K100. Reset via X4.',
              inputNodes: [
                {
                  id: 'node-t0-edge',
                  nodeType: 'element',
                  element: {
                    id: 'el-t0-edge',
                    kind: 'contact',
                    contactType: 'POS_EDGE',
                    address: 'T0',
                    symbol: 'SPRAY_TMR',
                  },
                },
              ],
              outputs: [
                {
                  id: 'el-c0-inst',
                  kind: 'instruction',
                  op: 'CTU',
                  address: 'C0',
                  symbol: 'PART_CNT',
                  comment: 'Painted Workpiece Counter',
                  params: {
                    target: 'C0',
                    presetOrSrcA: 'K100',
                  },
                },
              ],
            },
            {
              id: 'rung-5',
              number: 5,
              title: 'Counter Reset & Status Indication',
              comment: 'Resets batch counter C0 when operator presses Counter Reset (X4).',
              inputNodes: [
                {
                  id: 'node-x4-rst',
                  nodeType: 'element',
                  element: {
                    id: 'el-x4-rst',
                    kind: 'contact',
                    contactType: 'NO',
                    address: 'X4',
                    symbol: 'CNT_RST_PB',
                    comment: 'Batch Counter Reset Pushbutton',
                  },
                },
              ],
              outputs: [
                {
                  id: 'el-c0-rst',
                  kind: 'coil',
                  coilType: 'RST',
                  address: 'C0',
                  symbol: 'PART_CNT',
                  comment: 'Reset Batch Counter C0',
                },
              ],
            },
            {
              id: 'rung-6',
              number: 6,
              title: 'Operator Panel Run Indicator',
              comment: 'Illuminates green stack light (Y2) while system is running.',
              inputNodes: [
                {
                  id: 'node-m0-r6',
                  nodeType: 'element',
                  element: {
                    id: 'el-m0-r6',
                    kind: 'contact',
                    contactType: 'NO',
                    address: 'M0',
                    symbol: 'SYS_RUN',
                  },
                },
              ],
              outputs: [
                {
                  id: 'el-y2-out',
                  kind: 'coil',
                  coilType: 'OUT',
                  address: 'Y2',
                  symbol: 'RUN_LAMP',
                  comment: 'Panel Green Run Indicator Lamp',
                },
              ],
            },
          ],
        },
      ],
    },
  ];

  const symbols: PLCProject['symbols'] = [
    { address: 'X0', symbol: 'START_PB', category: 'INPUT', dataType: 'BOOL', comment: 'Cycle Start Pushbutton (NO)' },
    { address: 'X1', symbol: 'ESTOP_TRIP', category: 'INPUT', dataType: 'BOOL', comment: 'E-Stop Trip Status (ON = Tripped)' },
    { address: 'X2', symbol: 'OBJ_SENSOR', category: 'INPUT', dataType: 'BOOL', comment: 'Workpiece Photoelectric Sensor' },
    { address: 'X3', symbol: 'STOP_PB', category: 'INPUT', dataType: 'BOOL', comment: 'Normal Stop Pushbutton' },
    { address: 'X4', symbol: 'CNT_RST_PB', category: 'INPUT', dataType: 'BOOL', comment: 'Part Counter Reset Pushbutton' },
    { address: 'Y0', symbol: 'CONVEYOR_MTR', category: 'OUTPUT', dataType: 'BOOL', comment: 'Main Conveyor Motor Contactor' },
    { address: 'Y1', symbol: 'SPRAY_VALVE', category: 'OUTPUT', dataType: 'BOOL', comment: 'Paint Spray Nozzle Solenoid' },
    { address: 'Y2', symbol: 'RUN_LAMP', category: 'OUTPUT', dataType: 'BOOL', comment: 'Control Panel Green Run Lamp' },
    { address: 'M0', symbol: 'SYS_RUN', category: 'INTERNAL', dataType: 'BOOL', comment: 'Master System Running Latch' },
    { address: 'M1', symbol: 'SPRAY_CYCL', category: 'INTERNAL', dataType: 'BOOL', comment: 'Active Spraying Cycle Flag' },
    { address: 'T0', symbol: 'SPRAY_TMR', category: 'TIMER', dataType: 'TIME', comment: '5.0s Paint Spray Dwell Timer (K50)' },
    { address: 'C0', symbol: 'PART_CNT', category: 'COUNTER', dataType: 'INT', comment: 'Completed Painted Parts Counter' },
  ];

  return {
    id: 'proj-paint-spray-fx5u',
    name: 'Paint_Spray_Station_v2',
    description:
      'Automatic conveyor and 5-second paint spraying station for Mitsubishi MELSEC iQ-F FX5U with workpiece detection, batch counting, and emergency stop interlock.',
    manufacturer: 'mitsubishi',
    plcModel: 'MELSEC iQ-F FX5U-32MR/ES',
    firmware: 'Ver. 1.240',
    version: '1.0.0',
    createdAt: now,
    updatedAt: now,
    programs,
    symbols,
    history: [
      {
        version: '1.0.0',
        timestamp: now,
        note: 'Initial structured FX5U paint spraying ladder diagram',
        programs: JSON.parse(JSON.stringify(programs)),
        symbols: JSON.parse(JSON.stringify(symbols)),
      },
    ],
  };
}

export function createStarDeltaFX5UProject(): PLCProject {
  const now = new Date().toISOString();
  const programs: PLCProject['programs'] = [
    {
      id: 'prog-sd',
      name: 'MOTOR_STAR_DELTA',
      programType: 'MAIN',
      networks: [
        {
          id: 'net-sd',
          name: 'Star_Delta_Starter',
          description: 'Three-phase induction motor reduced-voltage Star-Delta starter with electrical interlocks',
          rungs: [
            {
              id: 'sd-r0',
              number: 0,
              title: 'Main Contactor Seal-In',
              comment: 'Start PB (X0) energizes Main Contactor (Y0) unless Stop (X1) or Overload Relay (X2) trips.',
              inputNodes: [
                {
                  id: 'sd-par-0',
                  nodeType: 'parallel',
                  branches: [
                    [
                      {
                        id: 'sd-n0',
                        nodeType: 'element',
                        element: { id: 'sd-e0', kind: 'contact', contactType: 'NO', address: 'X0', symbol: 'MTR_START' },
                      },
                    ],
                    [
                      {
                        id: 'sd-n1',
                        nodeType: 'element',
                        element: { id: 'sd-e1', kind: 'contact', contactType: 'NO', address: 'Y0', symbol: 'KM_MAIN' },
                      },
                    ],
                  ],
                },
                {
                  id: 'sd-n2',
                  nodeType: 'element',
                  element: { id: 'sd-e2', kind: 'contact', contactType: 'NC', address: 'X1', symbol: 'MTR_STOP' },
                },
                {
                  id: 'sd-n3',
                  nodeType: 'element',
                  element: { id: 'sd-e3', kind: 'contact', contactType: 'NC', address: 'X2', symbol: 'OL_TRIP' },
                },
              ],
              outputs: [
                { id: 'sd-e4', kind: 'coil', coilType: 'OUT', address: 'Y0', symbol: 'KM_MAIN', comment: 'Main Line Contactor' },
              ],
            },
            {
              id: 'sd-r1',
              number: 1,
              title: 'Star-to-Delta Changeover Timer (4.0s)',
              comment: 'Runs T0 for K40 (4.0 seconds) once Main Contactor Y0 is energized.',
              inputNodes: [
                {
                  id: 'sd-n4',
                  nodeType: 'element',
                  element: { id: 'sd-e5', kind: 'contact', contactType: 'NO', address: 'Y0', symbol: 'KM_MAIN' },
                },
              ],
              outputs: [
                {
                  id: 'sd-e6',
                  kind: 'instruction',
                  op: 'TON',
                  address: 'T0',
                  symbol: 'STAR_TMR',
                  params: { target: 'T0', presetOrSrcA: 'K40', timebaseMs: 100 },
                },
              ],
            },
            {
              id: 'sd-r2',
              number: 2,
              title: 'Star Contactor with Delta Interlock',
              comment: 'Energizes Star Contactor (Y1) while T0 has not expired and Delta Contactor (Y2) is OFF.',
              inputNodes: [
                {
                  id: 'sd-n5',
                  nodeType: 'element',
                  element: { id: 'sd-e7', kind: 'contact', contactType: 'NO', address: 'Y0', symbol: 'KM_MAIN' },
                },
                {
                  id: 'sd-n6',
                  nodeType: 'element',
                  element: { id: 'sd-e8', kind: 'contact', contactType: 'NC', address: 'T0', symbol: 'STAR_TMR' },
                },
                {
                  id: 'sd-n7',
                  nodeType: 'element',
                  element: { id: 'sd-e9', kind: 'contact', contactType: 'NC', address: 'Y2', symbol: 'KM_DELTA' },
                },
              ],
              outputs: [
                { id: 'sd-e10', kind: 'coil', coilType: 'OUT', address: 'Y1', symbol: 'KM_STAR', comment: 'Star Contactor' },
              ],
            },
            {
              id: 'sd-r3',
              number: 3,
              title: 'Delta Contactor with Star Interlock',
              comment: 'Energizes Delta Contactor (Y2) after T0 expires and Star Contactor (Y1) is verified OFF.',
              inputNodes: [
                {
                  id: 'sd-n8',
                  nodeType: 'element',
                  element: { id: 'sd-e11', kind: 'contact', contactType: 'NO', address: 'Y0', symbol: 'KM_MAIN' },
                },
                {
                  id: 'sd-n9',
                  nodeType: 'element',
                  element: { id: 'sd-e12', kind: 'contact', contactType: 'NO', address: 'T0', symbol: 'STAR_TMR' },
                },
                {
                  id: 'sd-n10',
                  nodeType: 'element',
                  element: { id: 'sd-e13', kind: 'contact', contactType: 'NC', address: 'Y1', symbol: 'KM_STAR' },
                },
              ],
              outputs: [
                { id: 'sd-e14', kind: 'coil', coilType: 'OUT', address: 'Y2', symbol: 'KM_DELTA', comment: 'Delta Contactor' },
              ],
            },
          ],
        },
      ],
    },
  ];

  const symbols: PLCProject['symbols'] = [
    { address: 'X0', symbol: 'MTR_START', category: 'INPUT', dataType: 'BOOL', comment: 'Motor Start Pushbutton' },
    { address: 'X1', symbol: 'MTR_STOP', category: 'INPUT', dataType: 'BOOL', comment: 'Motor Stop Pushbutton' },
    { address: 'X2', symbol: 'OL_TRIP', category: 'INPUT', dataType: 'BOOL', comment: 'Thermal Overload Relay Trip' },
    { address: 'Y0', symbol: 'KM_MAIN', category: 'OUTPUT', dataType: 'BOOL', comment: 'Main Line Contactor' },
    { address: 'Y1', symbol: 'KM_STAR', category: 'OUTPUT', dataType: 'BOOL', comment: 'Star Contactor' },
    { address: 'Y2', symbol: 'KM_DELTA', category: 'OUTPUT', dataType: 'BOOL', comment: 'Delta Contactor' },
    { address: 'T0', symbol: 'STAR_TMR', category: 'TIMER', dataType: 'TIME', comment: '4.0s Star-to-Delta Timer' },
  ];

  return {
    id: 'proj-star-delta-fx5u',
    name: 'Motor_Star_Delta_FX5U',
    description: 'Reduced-voltage three-phase Star-Delta motor starter with software interlocks and overload trip protection.',
    manufacturer: 'mitsubishi',
    plcModel: 'MELSEC iQ-F FX5U-32MR/ES',
    firmware: 'Ver. 1.240',
    version: '1.0.0',
    createdAt: now,
    updatedAt: now,
    programs,
    symbols,
    history: [
      {
        version: '1.0.0',
        timestamp: now,
        note: 'Initial Star-Delta template',
        programs: JSON.parse(JSON.stringify(programs)),
        symbols: JSON.parse(JSON.stringify(symbols)),
      },
    ],
  };
}

export function createTankPumpSiemensProject(): PLCProject {
  const now = new Date().toISOString();
  const programs: PLCProject['programs'] = [
    {
      id: 'prog-tank',
      name: 'OB1_TANK_CONTROL',
      programType: 'MAIN',
      networks: [
        {
          id: 'net-tank',
          name: 'Level_Fill_Control',
          description: 'Automatic dual-float tank fill pump control for Siemens SIMATIC S7-1200',
          rungs: [
            {
              id: 'tk-r0',
              number: 0,
              title: 'Pump Auto Fill Hysteresis Latch',
              comment: 'Starts Fill Pump (%Q0.0) on Low Level (%I0.0) and stops on High Level (%I0.1) or Dry-Run Fault (%I0.2).',
              inputNodes: [
                {
                  id: 'tk-par-0',
                  nodeType: 'parallel',
                  branches: [
                    [
                      {
                        id: 'tk-n0',
                        nodeType: 'element',
                        element: { id: 'tk-e0', kind: 'contact', contactType: 'NO', address: '%I0.0', symbol: 'LVL_LOW' },
                      },
                    ],
                    [
                      {
                        id: 'tk-n1',
                        nodeType: 'element',
                        element: { id: 'tk-e1', kind: 'contact', contactType: 'NO', address: '%Q0.0', symbol: 'FILL_PUMP' },
                      },
                    ],
                  ],
                },
                {
                  id: 'tk-n2',
                  nodeType: 'element',
                  element: { id: 'tk-e2', kind: 'contact', contactType: 'NC', address: '%I0.1', symbol: 'LVL_HIGH' },
                },
                {
                  id: 'tk-n3',
                  nodeType: 'element',
                  element: { id: 'tk-e3', kind: 'contact', contactType: 'NC', address: '%I0.2', symbol: 'DRY_RUN_FLT' },
                },
              ],
              outputs: [
                { id: 'tk-e4', kind: 'coil', coilType: 'OUT', address: '%Q0.0', symbol: 'FILL_PUMP', comment: 'Inlet Feed Pump Motor' },
              ],
            },
            {
              id: 'tk-r1',
              number: 1,
              title: 'Dry-Run Fault Alarm Beacon',
              comment: 'Activates Fault Beacon (%Q0.1) whenever Dry-Run Fault (%I0.2) is active.',
              inputNodes: [
                {
                  id: 'tk-n4',
                  nodeType: 'element',
                  element: { id: 'tk-e5', kind: 'contact', contactType: 'NO', address: '%I0.2', symbol: 'DRY_RUN_FLT' },
                },
              ],
              outputs: [
                { id: 'tk-e6', kind: 'coil', coilType: 'OUT', address: '%Q0.1', symbol: 'FAULT_BEACON', comment: 'Red Fault Strobe' },
              ],
            },
          ],
        },
      ],
    },
  ];

  const symbols: PLCProject['symbols'] = [
    { address: '%I0.0', symbol: 'LVL_LOW', category: 'INPUT', dataType: 'BOOL', comment: 'Low Tank Level Switch' },
    { address: '%I0.1', symbol: 'LVL_HIGH', category: 'INPUT', dataType: 'BOOL', comment: 'High Tank Level Switch' },
    { address: '%I0.2', symbol: 'DRY_RUN_FLT', category: 'INPUT', dataType: 'BOOL', comment: 'Suction Dry-Run Fault Switch' },
    { address: '%Q0.0', symbol: 'FILL_PUMP', category: 'OUTPUT', dataType: 'BOOL', comment: 'Tank Fill Pump Motor' },
    { address: '%Q0.1', symbol: 'FAULT_BEACON', category: 'OUTPUT', dataType: 'BOOL', comment: 'Red Alarm Beacon' },
  ];

  return {
    id: 'proj-tank-s71200',
    name: 'Tank_Fill_S7_1200',
    description: 'Automatic dual-switch tank fill pump control with hysteresis latching and dry-run protection for Siemens S7-1200.',
    manufacturer: 'siemens',
    plcModel: 'SIMATIC S7-1200 CPU 1214C DC/DC/DC',
    firmware: 'V4.6',
    version: '1.0.0',
    createdAt: now,
    updatedAt: now,
    programs,
    symbols,
    history: [
      {
        version: '1.0.0',
        timestamp: now,
        note: 'Initial Siemens S7-1200 tank pump template',
        programs: JSON.parse(JSON.stringify(programs)),
        symbols: JSON.parse(JSON.stringify(symbols)),
      },
    ],
  };
}

export function createBasicMotorControlFX5UProject(): PLCProject {
  const now = new Date().toISOString();
  const programs: PLCProject['programs'] = [
    {
      id: 'prog-basic-motor',
      name: 'MAIN',
      programType: 'MAIN',
      networks: [
        {
          id: 'net-basic-motor',
          name: 'Basic_Motor_Control',
          description:
            'Phase 2 reference example: start/stop seal-in latch, overload fault stop, running lamp, and fault lamp for Mitsubishi FX5U (educational example — hardwired safety relays required for production).',
          rungs: [
            {
              id: 'bm-r0',
              number: 0,
              title: 'Motor Start/Stop Seal-In & Overload Stop',
              comment:
                'Start (X0) OR Motor Run (Y0) latches Motor Contactor (Y0) when Stop (X1) and Thermal Overload (X2) are not tripped.',
              inputNodes: [
                {
                  id: 'bm-par-0',
                  nodeType: 'parallel',
                  branches: [
                    [
                      {
                        id: 'bm-n0',
                        nodeType: 'element',
                        element: {
                          id: 'bm-e0',
                          kind: 'contact',
                          contactType: 'NO',
                          address: 'X0',
                          symbol: 'START_PB',
                          comment: 'Start Pushbutton (NO)',
                        },
                      },
                    ],
                    [
                      {
                        id: 'bm-n1',
                        nodeType: 'element',
                        element: {
                          id: 'bm-e1',
                          kind: 'contact',
                          contactType: 'NO',
                          address: 'Y0',
                          symbol: 'MOTOR_RUN',
                          comment: 'Motor Seal-In Feedback',
                        },
                      },
                    ],
                  ],
                },
                {
                  id: 'bm-n2',
                  nodeType: 'element',
                  element: {
                    id: 'bm-e2',
                    kind: 'contact',
                    contactType: 'NC',
                    address: 'X1',
                    symbol: 'STOP_PB',
                    comment: 'Stop Pushbutton (De-energizes Motor)',
                  },
                },
                {
                  id: 'bm-n3',
                  nodeType: 'element',
                  element: {
                    id: 'bm-e3',
                    kind: 'contact',
                    contactType: 'NC',
                    address: 'X2',
                    symbol: 'OVERLOAD_TRIP',
                    comment: 'Thermal Overload Relay Trip (OFF=Healthy)',
                  },
                },
              ],
              outputs: [
                {
                  id: 'bm-e4',
                  kind: 'coil',
                  coilType: 'OUT',
                  address: 'Y0',
                  symbol: 'MOTOR_RUN',
                  comment: 'Motor Starter Contactor Coil',
                },
              ],
            },
            {
              id: 'bm-r1',
              number: 1,
              title: 'Motor Running Status Lamp',
              comment: 'Illuminates green Running Lamp (Y1) whenever Motor Contactor (Y0) is energized.',
              inputNodes: [
                {
                  id: 'bm-n4',
                  nodeType: 'element',
                  element: {
                    id: 'bm-e5',
                    kind: 'contact',
                    contactType: 'NO',
                    address: 'Y0',
                    symbol: 'MOTOR_RUN',
                  },
                },
              ],
              outputs: [
                {
                  id: 'bm-e6',
                  kind: 'coil',
                  coilType: 'OUT',
                  address: 'Y1',
                  symbol: 'RUN_LAMP',
                  comment: 'Green Motor Running Lamp',
                },
              ],
            },
            {
              id: 'bm-r2',
              number: 2,
              title: 'Overload Fault Indicator Lamp',
              comment: 'Illuminates red Fault Lamp (Y2) when Thermal Overload (X2) trips.',
              inputNodes: [
                {
                  id: 'bm-n5',
                  nodeType: 'element',
                  element: {
                    id: 'bm-e7',
                    kind: 'contact',
                    contactType: 'NO',
                    address: 'X2',
                    symbol: 'OVERLOAD_TRIP',
                  },
                },
              ],
              outputs: [
                {
                  id: 'bm-e8',
                  kind: 'coil',
                  coilType: 'OUT',
                  address: 'Y2',
                  symbol: 'FAULT_LAMP',
                  comment: 'Red Overload Fault Lamp',
                },
              ],
            },
          ],
        },
      ],
    },
  ];

  const symbols: PLCProject['symbols'] = [
    { address: 'X0', symbol: 'START_PB', category: 'INPUT', dataType: 'BOOL', comment: 'Start Pushbutton' },
    { address: 'X1', symbol: 'STOP_PB', category: 'INPUT', dataType: 'BOOL', comment: 'Stop Pushbutton' },
    { address: 'X2', symbol: 'OVERLOAD_TRIP', category: 'INPUT', dataType: 'BOOL', comment: 'Thermal Overload Fault Input' },
    { address: 'Y0', symbol: 'MOTOR_RUN', category: 'OUTPUT', dataType: 'BOOL', comment: 'Motor Starter Contactor' },
    { address: 'Y1', symbol: 'RUN_LAMP', category: 'OUTPUT', dataType: 'BOOL', comment: 'Green Motor Running Lamp' },
    { address: 'Y2', symbol: 'FAULT_LAMP', category: 'OUTPUT', dataType: 'BOOL', comment: 'Red Overload Fault Lamp' },
  ];

  return {
    id: 'proj-basic-motor-fx5u',
    name: 'Basic_Motor_Control_FX5U',
    description:
      'Educational Phase 2 reference example: start/stop seal-in latch with overload trip stop, running lamp, and fault indicator for Mitsubishi FX5U.',
    manufacturer: 'mitsubishi',
    plcModel: 'MELSEC iQ-F FX5U-32MR/ES',
    firmware: 'Ver. 1.240',
    version: '1.0.0',
    createdAt: now,
    updatedAt: now,
    programs,
    symbols,
    history: [
      {
        version: '1.0.0',
        timestamp: now,
        note: 'Initial Phase 2 Basic Motor Control example',
        programs: JSON.parse(JSON.stringify(programs)),
        symbols: JSON.parse(JSON.stringify(symbols)),
      },
    ],
  };
}

