import {
  LadderElement,
  LadderRung,
  LadderSeriesNode,
  PLCProject,
} from '../core/types';
import {
  getActiveNetworkRungs,
  nextId,
} from '../core/ladder-ops';
import { getManufacturerAdapter } from '../manufacturers/registry';
import {
  universalProjectToWorkspaceProject,
} from '../core/universal-bridge';
import {
  importProjectFile,
  validateUploadedFileSecurity,
} from '../../packages/plc-import-export/src/index';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Generate Mitsubishi GX Works3-style Instruction List (IL) mnemonics */
export function generateMitsubishiIL(project: PLCProject): string {
  const rungs = getActiveNetworkRungs(project);
  const lines: string[] = [
    `; PLC GENIUS — Mitsubishi IL Mnemonic Export`,
    `; Project: ${project.name} | Model: ${project.plcModel}`,
    `; WARNING: Engineering review required in GX Works3 before deployment.`,
    ``,
  ];

  const emitSeries = (nodes: LadderSeriesNode[], isFirst: boolean): string[] => {
    const out: string[] = [];
    nodes.forEach((node, idx) => {
      const start = isFirst && idx === 0;
      if (node.nodeType === 'element') {
        const el = node.element;
        if (el.kind === 'contact') {
          const op =
            el.contactType === 'NO'
              ? start
                ? 'LD'
                : 'AND'
              : el.contactType === 'NC'
                ? start
                  ? 'LDI'
                  : 'ANI'
                : el.contactType === 'POS_EDGE'
                  ? start
                    ? 'LDP'
                    : 'ANDP'
                  : start
                    ? 'LDF'
                    : 'ANDF';
          out.push(`${op.padEnd(6)} ${el.address}${el.symbol ? `  ; ${el.symbol}` : ''}`);
        } else if (el.kind === 'instruction') {
          const cmpOp =
            el.op === 'CMP_EQ'
              ? start
                ? 'LD='
                : 'AND='
              : el.op === 'CMP_GT'
                ? start
                  ? 'LD>'
                  : 'AND>'
                : start
                  ? 'LD<'
                  : 'AND<';
          out.push(`${cmpOp.padEnd(6)} ${el.params.presetOrSrcA} ${el.params.srcB ?? 'K0'}`);
        }
      } else {
        // Parallel OR-group
        node.branches.forEach((br, brIdx) => {
          if (br.length === 1 && br[0].nodeType === 'element' && br[0].element.kind === 'contact') {
            const el = br[0].element;
            const op =
              brIdx === 0
                ? el.contactType === 'NO'
                  ? 'LD'
                  : el.contactType === 'NC'
                    ? 'LDI'
                    : el.contactType === 'POS_EDGE'
                      ? 'LDP'
                      : 'LDF'
                : el.contactType === 'NO'
                  ? 'OR'
                  : el.contactType === 'NC'
                    ? 'ORI'
                    : el.contactType === 'POS_EDGE'
                      ? 'ORP'
                      : 'ORF';
            out.push(`${op.padEnd(6)} ${el.address}${el.symbol ? `  ; ${el.symbol}` : ''}`);
          } else {
            out.push(...emitSeries(br, true));
            if (brIdx > 0) out.push('ORB');
          }
        });
        if (!start) out.push('ANB');
      }
    });
    return out;
  };

  for (const rung of rungs) {
    lines.push(`; --- Rung ${rung.number}: ${rung.title} ---`);
    if (rung.inputNodes.length === 0) {
      lines.push('LD     SM400  ; Always ON');
    } else {
      lines.push(...emitSeries(rung.inputNodes, true));
    }
    for (const outEl of rung.outputs) {
      if (outEl.kind === 'coil') {
        const op =
          outEl.coilType === 'SET'
            ? 'SET'
            : outEl.coilType === 'RST'
              ? 'RST'
              : 'OUT';
        lines.push(`${op.padEnd(6)} ${outEl.address}${outEl.symbol ? `  ; ${outEl.symbol}` : ''}`);
      } else if (outEl.kind === 'instruction') {
        if (outEl.op === 'TON' || outEl.op === 'TOF' || outEl.op === 'CTU' || outEl.op === 'CTD') {
          lines.push(`OUT    ${outEl.address} ${outEl.params.presetOrSrcA}  ; ${outEl.op}`);
        } else if (outEl.op === 'MOV') {
          lines.push(`MOV    ${outEl.params.presetOrSrcA} ${outEl.address}`);
        } else {
          lines.push(`${outEl.op.padEnd(6)} ${outEl.params.presetOrSrcA} ${outEl.params.srcB ?? 'K0'} ${outEl.address}`);
        }
      }
    }
    lines.push('');
  }

  lines.push('END');
  return lines.join('\n');
}

/** Generate IEC 61131-3 Structured Text (ST) representation from the Ladder AST */
export function generateStructuredText(project: PLCProject): string {
  const rungs = getActiveNetworkRungs(project);
  const lines: string[] = [
    `(* PLC GENIUS — IEC 61131-3 Structured Text Representation *)`,
    `(* Project: ${project.name} | Target: ${project.plcModel} *)`,
    `PROGRAM ${project.programs[0]?.name || 'MAIN'}`,
    `VAR`,
  ];

  for (const sym of project.symbols) {
    const varName = sym.symbol || sym.address.replace(/[^A-Za-z0-9_]/g, '_');
    lines.push(`  ${varName} AT ${sym.address} : ${sym.dataType}; (* ${sym.comment} *)`);
  }
  lines.push(`END_VAR`, ``);

  const exprSeries = (nodes: LadderSeriesNode[]): string => {
    if (nodes.length === 0) return 'TRUE';
    return nodes
      .map((n) => {
        if (n.nodeType === 'element') {
          const el = n.element;
          const label = el.symbol || el.address;
          if (el.kind === 'contact') {
            if (el.contactType === 'NO') return label;
            if (el.contactType === 'NC') return `NOT ${label}`;
            if (el.contactType === 'POS_EDGE') return `R_TRIG(${label})`;
            return `F_TRIG(${label})`;
          }
          if (el.kind === 'instruction') {
            const sym = el.op === 'CMP_EQ' ? '=' : el.op === 'CMP_GT' ? '>' : '<';
            return `(${el.params.presetOrSrcA} ${sym} ${el.params.srcB ?? '0'})`;
          }
          return 'TRUE';
        }
        const branches = n.branches.map((br) => `(${exprSeries(br)})`).join(' OR ');
        return `(${branches})`;
      })
      .join(' AND ');
  };

  for (const rung of rungs) {
    lines.push(`(* Rung ${rung.number}: ${rung.title} *)`);
    const cond = exprSeries(rung.inputNodes);
    for (const out of rung.outputs) {
      const target = out.symbol || out.address;
      if (out.kind === 'coil') {
        if (out.coilType === 'OUT') lines.push(`${target} := ${cond};`);
        else if (out.coilType === 'NEG') lines.push(`${target} := NOT (${cond});`);
        else if (out.coilType === 'SET') lines.push(`IF ${cond} THEN ${target} := TRUE; END_IF;`);
        else if (out.coilType === 'RST') lines.push(`IF ${cond} THEN ${target} := FALSE; END_IF;`);
      } else if (out.kind === 'instruction') {
        if (out.op === 'TON' || out.op === 'TOF') {
          lines.push(`${target}(IN := ${cond}, PT := ${out.params.presetOrSrcA});`);
        } else if (out.op === 'CTU' || out.op === 'CTD') {
          lines.push(`${target}(CU := ${cond}, PV := ${out.params.presetOrSrcA});`);
        } else if (out.op === 'MOV') {
          lines.push(`IF ${cond} THEN ${target} := ${out.params.presetOrSrcA}; END_IF;`);
        } else {
          const opChar =
            out.op === 'ADD'
              ? '+'
              : out.op === 'MUL'
                ? '*'
                : out.op === 'DIV'
                  ? '/'
                  : '-';
          lines.push(`IF ${cond} THEN ${target} := ${out.params.presetOrSrcA} ${opChar} ${out.params.srcB ?? '0'}; END_IF;`);
        }
      }
    }
    lines.push('');
  }

  lines.push(`END_PROGRAM`);
  return lines.join('\n');
}

/** Generate PLCopen XML 2.01 exchange artifact */
export function exportPLCopenXML(project: PLCProject): string {
  const adapter = getManufacturerAdapter(project.manufacturer);
  const rungs = getActiveNetworkRungs(project);
  let localId = 1;
  const ldElements: string[] = [];

  ldElements.push(`          <leftPowerRail localId="${localId++}" height="${Math.max(120, rungs.length * 90)}" width="2">
            <position x="10" y="20" />
            <connectionPointOut formalParameter="none" />
          </leftPowerRail>`);

  rungs.forEach((rung, rIdx) => {
    const y = 40 + rIdx * 90;
    const rungParts: string[] = [];
    rungParts.push(`            <!-- Rung ${rung.number}: ${escapeXml(rung.title)} -->`);
    rungParts.push(`            <comment localId="${localId++}" height="24" width="420">
              <position x="24" y="${y - 26}" />
              <content><xhtml xmlns="http://www.w3.org/1999/xhtml">${escapeXml(rung.title)} — ${escapeXml(rung.comment)}</xhtml></content>
            </comment>`);

    let x = 60;
    const emitNode = (node: LadderSeriesNode, yOffset: number) => {
      if (node.nodeType === 'element') {
        const el = node.element;
        if (el.kind === 'contact') {
          const neg = el.contactType === 'NC' ? 'true' : 'false';
          const edge =
            el.contactType === 'POS_EDGE'
              ? ' edge="rising"'
              : el.contactType === 'NEG_EDGE'
                ? ' edge="falling"'
                : '';
          rungParts.push(`            <contact localId="${localId++}" negated="${neg}"${edge} symbol="${escapeXml(el.symbol || el.address)}" width="32" height="24">
              <position x="${x}" y="${yOffset}" />
              <variable>${escapeXml(el.address)}</variable>
            </contact>`);
          x += 90;
        } else if (el.kind === 'instruction') {
          rungParts.push(`            <block localId="${localId++}" typeName="${escapeXml(el.op)}" instanceName="${escapeXml(el.address)}" width="110" height="48">
              <position x="${x}" y="${yOffset - 10}" />
              <inputVariables><variable formalParameter="IN1"><connectionPointIn /></variable></inputVariables>
              <outputVariables><variable formalParameter="Q"><connectionPointOut /></variable></outputVariables>
            </block>`);
          x += 120;
        }
      } else {
        const startX = x;
        let maxX = x;
        node.branches.forEach((br, bIdx) => {
          x = startX;
          br.forEach((child) => emitNode(child, yOffset + bIdx * 36));
          if (x > maxX) maxX = x;
        });
        x = maxX;
      }
    };

    rung.inputNodes.forEach((n) => emitNode(n, y));

    rung.outputs.forEach((out, oIdx) => {
      const oy = y + oIdx * 36;
      if (out.kind === 'coil') {
        const storage =
          out.coilType === 'SET' ? ' storage="set"' : out.coilType === 'RST' ? ' storage="reset"' : '';
        const negated = out.coilType === 'NEG' ? 'true' : 'false';
        rungParts.push(`            <coil localId="${localId++}" negated="${negated}"${storage} symbol="${escapeXml(out.symbol || out.address)}" width="32" height="24">
              <position x="620" y="${oy}" />
              <variable>${escapeXml(out.address)}</variable>
            </coil>`);
      } else if (out.kind === 'instruction') {
        rungParts.push(`            <block localId="${localId++}" typeName="${escapeXml(out.op)}" instanceName="${escapeXml(out.address)}" width="110" height="48">
              <position x="560" y="${oy - 10}" />
              <inputVariables><variable formalParameter="PT" preset="${escapeXml(out.params.presetOrSrcA)}"><connectionPointIn /></variable></inputVariables>
              <outputVariables><variable formalParameter="Q"><connectionPointOut /></variable></outputVariables>
            </block>`);
      }
    });

    ldElements.push(
      `          <plcgeniusRung number="${rung.number}" label="${escapeXml(rung.title)}" comment="${escapeXml(rung.comment)}">\n${rungParts.join('\n')}\n          </plcgeniusRung>`
    );
  });

  const varXml = project.symbols
    .map(
      (s) =>
        `            <variable name="${escapeXml(s.symbol || s.address)}" address="${escapeXml(s.address)}"><type><${s.dataType} /></type><documentation><xhtml xmlns="http://www.w3.org/1999/xhtml">${escapeXml(s.comment)}</xhtml></documentation></variable>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="utf-8"?>
<project xmlns="http://www.plcopen.org/xml/tc6_0201">
  <fileHeader companyName="PLC GENIUS" productName="PLC GENIUS" productVersion="1.0" creationDateTime="${escapeXml(project.updatedAt)}" />
  <contentHeader name="${escapeXml(project.name)}" version="${escapeXml(project.version)}">
    <coordinateInfo>
      <fbd><scaling x="1" y="1" /></fbd>
      <ld><scaling x="1" y="1" /></ld>
      <sfc><scaling x="1" y="1" /></sfc>
    </coordinateInfo>
    <addData>
      <data name="plcgenius:target" handleUnknown="implementation">
        <target manufacturer="${escapeXml(adapter.id)}" plcModel="${escapeXml(project.plcModel)}" software="${escapeXml(adapter.engineeringSoftware)}" />
      </data>
    </addData>
  </contentHeader>
  <types>
    <dataTypes />
    <pous>
      <pou name="${escapeXml(project.programs[0]?.name || 'MAIN')}" pouType="program">
        <interface>
          <localVars>
${varXml}
          </localVars>
        </interface>
        <body>
          <LD>
${ldElements.join('\n')}
          </LD>
        </body>
      </pou>
    </pous>
  </types>
</project>
`;
}

export function exportProjectJSON(project: PLCProject): string {
  return JSON.stringify(
    {
      schema: 'plc-genius-project/v1',
      exportedAt: new Date().toISOString(),
      safetyNotice:
        'Engineering review by a qualified controls engineer is mandatory before commissioning on physical equipment.',
      project,
    },
    null,
    2
  );
}

/** Safely parse imported PLC GENIUS JSON, PLCopen XML, FX5U IL, or Rockwell L5X */
export function importProjectFromText(
  rawText: string,
  filename: string
): { project?: PLCProject; warnings: string[]; error?: string } {
  const warnings: string[] = [];

  // Mandatory upfront security validation before parsing JSON/XML
  const security = validateUploadedFileSecurity({
    fileName: filename || 'uploaded.plc.json',
    content: rawText,
  });
  if (!security.safe) {
    const firstErr = security.findings.find((f) => f.severity === 'error');
    return {
      warnings,
      error: firstErr?.message ?? 'Uploaded file rejected by security policy.',
    };
  }

  const trimmed = rawText.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      // Support both Workspace schema v1 and Phase 2 Universal envelope v2.0.0
      if (
        parsed?.schemaVersion &&
        parsed?.project?.programs?.[0]?.networks?.[0]?.rungs &&
        Array.isArray(parsed.project.programs[0].networks[0].rungs) &&
        'mainPath' in (parsed.project.programs[0].networks[0].rungs[0] ?? {})
      ) {
        const bridged = universalProjectToWorkspaceProject(parsed.project);
        return { project: { ...bridged, id: nextId('proj') }, warnings };
      }
      const candidate: PLCProject = parsed.project ?? parsed;
      if (
        !candidate ||
        typeof candidate.name !== 'string' ||
        !Array.isArray(candidate.programs) ||
        !candidate.programs[0]?.networks?.[0]?.rungs
      ) {
        return {
          warnings,
          error: 'Invalid PLC GENIUS JSON structure: missing programs/networks/rungs.',
        };
      }
      return { project: { ...candidate, id: nextId('proj') }, warnings };
    } catch (err) {
      return {
        warnings,
        error: `Failed to parse JSON file "${filename}": ${(err as Error).message}`,
      };
    }
  }

  // Delegate XML, Mitsubishi IL, Rockwell L5X, and proprietary archive rejection to Phase 9 importer
  const pkgReport = importProjectFile({
    fileName: filename || 'imported.xml',
    content: rawText,
  });

  if (!pkgReport.ok || !pkgReport.project) {
    return {
      warnings: [...warnings, ...pkgReport.warnings],
      error:
        pkgReport.errors[0] ??
        `Unsupported or invalid file "${filename}". Supported: .plc.json, .xml (PLCopen), .il/.txt (FX5U IL), .l5x (Rockwell subset).`,
    };
  }

  const bridged = universalProjectToWorkspaceProject(pkgReport.project);
  return {
    project: { ...bridged, id: nextId('proj') },
    warnings: [...warnings, ...pkgReport.warnings],
  };
}
