import type {
  LadderRung,
  LogicalExpression,
  PLCProject,
  UniversalInstructionElement,
} from '../../../shared-types/src/index.ts';
import { convertRungToLogicalExpressions } from '../../../ladder-core/src/index.ts';

function xmlEscape(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeCdata(raw: string): string {
  return (raw || '').replace(/\]\]>/g, ']]]]><![CDATA[>');
}

function sanitizeTagBase(raw: string): { tagName: string; isModuleIO: boolean; isNumeric: boolean; memberSuffix: string; warning?: string } {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { tagName: 'Tag_Unassigned', isModuleIO: false, isNumeric: false, memberSuffix: '', warning: 'Empty tag mapped to Tag_Unassigned.' };
  }
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    return { tagName: trimmed, isModuleIO: false, isNumeric: true, memberSuffix: '' };
  }
  if (/^K(-?\d+)$/i.test(trimmed)) {
    const val = trimmed.replace(/^K/i, '');
    return { tagName: val, isModuleIO: false, isNumeric: true, memberSuffix: `Mapped constant "${trimmed}" to numeric literal "${val}".` };
  }
  if (/^T#(\d+)(MS|S)$/i.test(trimmed)) {
    const m = /^T#(\d+)(MS|S)$/i.exec(trimmed)!;
    const ms = m[2].toUpperCase() === 'S' ? String(Number(m[1]) * 1000) : m[1];
    return { tagName: ms, isModuleIO: false, isNumeric: true, memberSuffix: '' };
  }
  if (/^Local:\d+:(I|O)\.Data\.\d+$/i.test(trimmed)) {
    return { tagName: trimmed, isModuleIO: true, isNumeric: false, memberSuffix: '' };
  }

  // Separate member suffix such as Tmr.DN / Cnt.CU if valid
  const memberMatch = /^([A-Za-z_][A-Za-z0-9_]*)\.(DN|EN|TT|ACC|PRE|CU|CD|OV|UN)$/i.exec(trimmed);
  if (memberMatch) {
    const base = memberMatch[1].slice(0, 40);
    return { tagName: base, isModuleIO: false, isNumeric: false, memberSuffix: `.${memberMatch[2].toUpperCase()}` };
  }

  let safe = trimmed.replace(/[^A-Za-z0-9_]/g, '_');
  if (!/^[A-Za-z_]/.test(safe)) {
    safe = `Tag_${safe}`;
  }
  safe = safe.slice(0, 40);
  const changed = safe !== trimmed;
  return {
    tagName: safe,
    isModuleIO: false,
    isNumeric: false,
    memberSuffix: '',
    warning: changed ? `Mapped non-Logix identifier "${trimmed}" to controller tag "${safe}".` : undefined,
  };
}

function formatL5xTagRef(
  raw: string,
  tagRegistry: Map<string, { dataType: string; description: string }>,
  warningsSet: Set<string>,
  dataTypeHint = 'BOOL',
  description = ''
): string {
  const info = sanitizeTagBase(raw);
  if (info.isNumeric) return info.tagName;
  if (info.warning) warningsSet.add(info.warning);
  if (!info.isModuleIO && !tagRegistry.has(info.tagName)) {
    tagRegistry.set(info.tagName, {
      dataType: info.memberSuffix ? (dataTypeHint === 'COUNTER' ? 'COUNTER' : 'TIMER') : dataTypeHint,
      description,
    });
  }
  return `${info.tagName}${info.memberSuffix}`;
}

function expressionToL5xRll(
  expr: LogicalExpression,
  tagRegistry: Map<string, { dataType: string; description: string }>,
  warningsSet: Set<string>
): string {
  switch (expr.type) {
    case 'LITERAL':
      return expr.value ? '' : 'XIO(Always_True)';
    case 'CONTACT': {
      const ref = formatL5xTagRef(expr.device.address, tagRegistry, warningsSet, 'BOOL', expr.device.description || '');
      return `XIC(${ref})`;
    }
    case 'NOT': {
      if (expr.operand.type === 'CONTACT') {
        const ref = formatL5xTagRef(
          expr.operand.device.address,
          tagRegistry,
          warningsSet,
          'BOOL',
          expr.operand.device.description || ''
        );
        return `XIO(${ref})`;
      }
      warningsSet.add('Negated complex sub-expression simplified; verify rung logic inside Studio 5000.');
      return expressionToL5xRll(expr.operand, tagRegistry, warningsSet);
    }
    case 'EDGE': {
      const ref = formatL5xTagRef(expr.device.address, tagRegistry, warningsSet, 'BOOL', expr.device.description || '');
      const onsName = `${ref.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 35)}_ONS`;
      if (!tagRegistry.has(onsName)) {
        tagRegistry.set(onsName, { dataType: 'BOOL', description: `One-shot storage bit for ${ref}` });
      }
      warningsSet.add(`Edge contact on "${ref}" uses ONS storage bit "${onsName}" (Logix 5000 requirement).`);
      return expr.edge === 'RISING' ? `XIC(${ref}) ONS(${onsName})` : `XIO(${ref}) ONS(${onsName})`;
    }
    case 'INSTRUCTION_CONDITION': {
      const a = expr.operands[0]
        ? formatL5xTagRef(expr.operands[0].reference.address, tagRegistry, warningsSet, 'DINT')
        : '0';
      const b = expr.operands[1]
        ? formatL5xTagRef(expr.operands[1].reference.address, tagRegistry, warningsSet, 'DINT')
        : '0';
      const opMap: Record<string, string> = {
        CMP_EQ: 'EQU',
        CMP_NE: 'NEQ',
        CMP_GT: 'GRT',
        CMP_GE: 'GEQ',
        CMP_LT: 'LES',
        CMP_LE: 'LEQ',
      };
      const logixOp = opMap[expr.opcode.toUpperCase()] ?? 'EQU';
      return `${logixOp}(${a},${b})`;
    }
    case 'AND':
      return expr.operands
        .map((op) => expressionToL5xRll(op, tagRegistry, warningsSet))
        .filter(Boolean)
        .join(' ');
    case 'OR': {
      const branches = expr.operands
        .map((op) => expressionToL5xRll(op, tagRegistry, warningsSet))
        .filter(Boolean);
      if (branches.length === 0) return '';
      if (branches.length === 1) return branches[0];
      return `[${branches.join(' , ')}]`;
    }
  }
}

function serializeOutputElementToL5x(
  rung: LadderRung,
  outElId: string,
  tagRegistry: Map<string, { dataType: string; description: string }>,
  warningsSet: Set<string>
): string {
  const outEl = rung.outputInstructions.find((o) => o.id === outElId);
  if (!outEl) return '';

  if (outEl.kind === 'coil') {
    const ref = formatL5xTagRef(outEl.device.address, tagRegistry, warningsSet, 'BOOL', outEl.device.description || '');
    if (outEl.coilType === 'SET') return `OTL(${ref})`;
    if (outEl.coilType === 'RESET') return `OTU(${ref})`;
    if (outEl.coilType === 'NEGATED') {
      warningsSet.add(`Rung ${rung.rungNumber}: Studio 5000 does not support negated output coils; emitted OTE(${ref}) with review warning.`);
    }
    return `OTE(${ref})`;
  }

  const inst = outEl as UniversalInstructionElement;
  const op = inst.opcode.toUpperCase();
  if (op === 'TON' || op === 'TOF' || op === 'RTO') {
    const tmrTag = formatL5xTagRef(inst.device.address, tagRegistry, warningsSet, 'TIMER', inst.comment || '');
    const presetRaw = inst.operands[0]?.reference.address ?? '1000';
    const presetInfo = sanitizeTagBase(presetRaw);
    return `${op}(${tmrTag},${presetInfo.tagName},0)`;
  }
  if (op === 'CTU' || op === 'CTD') {
    const cntTag = formatL5xTagRef(inst.device.address, tagRegistry, warningsSet, 'COUNTER', inst.comment || '');
    const presetRaw = inst.operands[0]?.reference.address ?? '10';
    const presetInfo = sanitizeTagBase(presetRaw);
    return `${op}(${cntTag},${presetInfo.tagName},0)`;
  }
  if (op === 'MOV') {
    const src = formatL5xTagRef(inst.operands[0]?.reference.address ?? '0', tagRegistry, warningsSet, 'DINT');
    const dst = formatL5xTagRef(inst.operands[1]?.reference.address ?? inst.device.address, tagRegistry, warningsSet, 'DINT');
    return `MOV(${src},${dst})`;
  }
  if (op === 'ADD' || op === 'SUB' || op === 'MUL' || op === 'DIV') {
    const a = formatL5xTagRef(inst.operands[0]?.reference.address ?? '0', tagRegistry, warningsSet, 'DINT');
    const b = formatL5xTagRef(inst.operands[1]?.reference.address ?? '1', tagRegistry, warningsSet, 'DINT');
    const dst = formatL5xTagRef(inst.operands[2]?.reference.address ?? inst.device.address, tagRegistry, warningsSet, 'DINT');
    return `${op}(${a},${b},${dst})`;
  }

  warningsSet.add(`Rung ${rung.rungNumber}: Instruction "${op}" emitted with manual review notice.`);
  return `NOP()`;
}

/**
 * Generates a structured Rockwell Studio 5000 Logix Designer L5X XML document
 * containing controller metadata, base tags, and RLL neutral-text rungs.
 * Never claims verification inside official Studio 5000 software.
 */
export function serializeProjectToRockwellL5X(
  project: PLCProject,
  options?: { cpuModel?: string; softwareRevision?: string }
): { xml: string; warnings: string[] } {
  const warningsSet = new Set<string>([
    'Rockwell Studio 5000 L5X XML exchange subset — NOT compiled or verified inside official Studio 5000 Logix Designer.',
  ]);
  const tagRegistry = new Map<string, { dataType: string; description: string }>();

  const ctrlName = (project.name || 'PLC_Genius_Controller').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 40) || 'PLC_Genius_Ctrl';
  const cpuModel = options?.cpuModel || project.plcModel || '5069-L306ER';
  const swRev = options?.softwareRevision || '35.00';

  const rungXmlList: string[] = [];
  let rungCounter = 0;

  for (const prog of project.programs) {
    for (const net of prog.networks) {
      for (const rung of net.rungs) {
        const commentText = [rung.label, rung.comment].filter(Boolean).join(' — ');
        const logic = convertRungToLogicalExpressions(rung);
        let neutralText = 'NOP();';

        if (!logic.ok) {
          warningsSet.add(`Rung ${rung.rungNumber}: ${logic.message}`);
          neutralText = `NOP();`;
        } else {
          const condText = expressionToL5xRll(logic.driveCondition, tagRegistry, warningsSet);
          const outCalls = logic.outputs.map((o) =>
            serializeOutputElementToL5x(rung, o.elementId, tagRegistry, warningsSet)
          ).filter(Boolean);
          const outClause =
            outCalls.length <= 1 ? (outCalls[0] ?? 'NOP()') : `[${outCalls.join(' , ')}]`;
          neutralText = `${condText ? `${condText} ` : ''}${outClause};`;
        }

        rungXmlList.push(
          [
            `            <Rung Number="${rungCounter}" Type="N">`,
            commentText ? `              <Comment><![CDATA[${escapeCdata(commentText)}]]></Comment>` : '',
            `              <Text><![CDATA[${escapeCdata(neutralText)}]]></Text>`,
            `            </Rung>`,
          ]
            .filter(Boolean)
            .join('\n')
        );
        rungCounter += 1;
      }
    }
  }

  const tagsXml = Array.from(tagRegistry.entries())
    .map(([name, meta]) => {
      const descBlock = meta.description
        ? `\n      <Description><![CDATA[${escapeCdata(meta.description)}]]></Description>`
        : '';
      return `    <Tag Name="${xmlEscape(name)}" TagType="Base" DataType="${xmlEscape(meta.dataType)}" Constant="false" ExternalAccess="Read/Write">${descBlock ? `${descBlock}\n    ` : ''}</Tag>`;
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<!-- Generated by PLC GENIUS — Studio 5000 L5X XML Exchange Subset (officialSoftwareTested=false) -->
<RSLogix5000Content SchemaRevision="1.0" SoftwareRevision="${xmlEscape(swRev)}" TargetName="${xmlEscape(ctrlName)}" TargetType="Controller" ContainsContext="true" Owner="PLC GENIUS" ExportDate="${xmlEscape(new Date().toUTCString())}" ExportOptions="References DecoratedData ForceProtectedEncoding AllProjDocTrans">
  <Controller Use="Target" Name="${xmlEscape(ctrlName)}" ProcessorType="${xmlEscape(cpuModel)}" MajorRev="35" MinorRev="11">
    <DataTypes />
    <Tags>
${tagsXml}
    </Tags>
    <Programs>
      <Program Name="MainProgram" TestEdits="false" MainRoutineName="MainRoutine" Disabled="false">
        <Tags />
        <Routines>
          <Routine Name="MainRoutine" Type="RLL">
            <RLLContent>
${rungXmlList.join('\n')}
            </RLLContent>
          </Routine>
        </Routines>
      </Program>
    </Programs>
    <Tasks>
      <Task Name="MainTask" Type="CONTINUOUS" Priority="10" Watchdog="500" DisableUpdateOutputs="false" InhibitTask="false">
        <ScheduledPrograms>
          <ScheduledProgram Name="MainProgram" />
        </ScheduledPrograms>
      </Task>
    </Tasks>
  </Controller>
</RSLogix5000Content>
`;

  return { xml, warnings: Array.from(warningsSet) };
}
