import type {
  LadderRung,
  PLCProject,
  UniversalLadderElement,
} from '../../../shared-types/src/index.ts';
import { sanitizeSvgForExport } from '../security/index.ts';

function escSvg(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function contactSymbolLabel(el: Extract<UniversalLadderElement, { kind: 'contact' }>): string {
  if (el.contactType === 'NC') return '--|/|---';
  if (el.contactType === 'POSITIVE_EDGE') return '--|P|---';
  if (el.contactType === 'NEGATIVE_EDGE') return '--|N|---';
  return '--| |---';
}

function outputSymbolLabel(el: UniversalLadderElement): string {
  if (el.kind === 'coil') {
    if (el.coilType === 'SET') return '-(S)-';
    if (el.coilType === 'RESET') return '-(R)-';
    if (el.coilType === 'NEGATED') return '-(/)-';
    return '-( )-';
  }
  if (el.kind === 'instruction') {
    return `[${el.opcode}]`;
  }
  return '[?]';
}

/**
 * Deterministic standalone multi-network SVG ladder diagram renderer.
 * Renders every program and network stacked vertically from the universal PLCProject model,
 * preserving left/right rails, contacts, parallel branches, outputs, addresses, and comments.
 */
export function serializeProjectToLadderSvg(project: PLCProject): string {
  const width = 980;
  const leftRailX = 64;
  const rightRailX = 928;
  let cursorY = 76;

  const bodySvg: string[] = [];
  const programs = Array.isArray(project?.programs) ? project.programs : [];

  for (const prog of programs) {
    for (const net of prog?.networks ?? []) {
      bodySvg.push(
        `<rect x="20" y="${cursorY}" width="${width - 40}" height="28" rx="4" fill="#EFF6FF" stroke="#BFDBFE" />`
      );
      bodySvg.push(
        `<text x="32" y="${cursorY + 18}" fill="#1E3A8A" font-family="ui-monospace, monospace" font-size="12" font-weight="700">${escSvg(`${prog.name} :: ${net.name}`)}</text>`
      );
      cursorY += 42;

      for (const rung of (net?.rungs ?? []) as LadderRung[]) {
        const branches = Array.isArray(rung.branches) ? rung.branches : [];
        const outputs = Array.isArray(rung.outputInstructions) ? rung.outputInstructions : [];
        const rowDepth = Math.max(1, branches.length + 1, outputs.length);
        const rungHeight = 46 + rowDepth * 52;
        const wireY = cursorY + 46;

        // Rung header banner
        bodySvg.push(
          `<rect x="${leftRailX + 8}" y="${cursorY}" width="${rightRailX - leftRailX - 16}" height="22" rx="3" fill="#F8FAFC" stroke="#E2E8F0" />`
        );
        bodySvg.push(
          `<text x="24" y="${wireY + 4}" fill="#475569" font-family="ui-monospace, monospace" font-size="12" font-weight="700">R${rung.rungNumber}</text>`
        );
        bodySvg.push(
          `<text x="${leftRailX + 16}" y="${cursorY + 15}" fill="#0F172A" font-family="sans-serif" font-size="11" font-weight="600">${escSvg(rung.label || `Rung ${rung.rungNumber}`)}${rung.comment ? escSvg(` — ${rung.comment.slice(0, 82)}`) : ''}</text>`
        );

        const elMap = new Map((rung.elements ?? []).map((e) => [e.id, e]));
        const outIds = new Set(outputs.map((o) => o.id));
        const mainInputs = (rung.mainPath?.elementIds ?? []).filter((id) => !outIds.has(id));

        // Base horizontal rung wire
        bodySvg.push(
          `<line x1="${leftRailX}" y1="${wireY}" x2="${rightRailX}" y2="${wireY}" stroke="#1E293B" stroke-width="1.6" />`
        );

        let xPos = leftRailX + 46;
        for (const elId of mainInputs) {
          const el = elMap.get(elId);
          if (!el) continue;
          const label =
            el.kind === 'contact'
              ? contactSymbolLabel(el)
              : el.kind === 'instruction'
                ? `[${el.opcode}]`
                : '[]';
          const addr = el.device?.address ?? '';
          const sym = el.symbol || el.device?.symbol || '';
          bodySvg.push(
            `<rect x="${xPos - 26}" y="${wireY - 14}" width="88" height="28" rx="3" fill="#FFFFFF" stroke="#475569" />`
          );
          bodySvg.push(
            `<text x="${xPos + 18}" y="${wireY + 4}" text-anchor="middle" fill="#0F172A" font-family="ui-monospace, monospace" font-size="11" font-weight="700">${escSvg(label)}</text>`
          );
          bodySvg.push(
            `<text x="${xPos + 18}" y="${wireY - 18}" text-anchor="middle" fill="#1D4ED8" font-family="ui-monospace, monospace" font-size="10.5" font-weight="700">${escSvg(addr)}</text>`
          );
          if (sym && sym !== addr) {
            bodySvg.push(
              `<text x="${xPos + 18}" y="${wireY + 26}" text-anchor="middle" fill="#475569" font-family="sans-serif" font-size="9">${escSvg(sym)}</text>`
            );
          }
          xPos += 116;
        }

        // Parallel branches drawn below primary row
        branches.forEach((br, bIdx) => {
          const brY = wireY + (bIdx + 1) * 48;
          const xStart = leftRailX + 18;
          const xEnd = Math.min(rightRailX - 180, Math.max(xStart + 140, xPos - 24));
          bodySvg.push(
            `<path d="M ${xStart} ${wireY} L ${xStart} ${brY} L ${xEnd} ${brY} L ${xEnd} ${wireY}" fill="none" stroke="#1E293B" stroke-width="1.4" />`
          );
          let bx = xStart + 36;
          for (const bElId of br.elementIds ?? []) {
            const bEl = elMap.get(bElId);
            if (!bEl) continue;
            const label =
              bEl.kind === 'contact'
                ? contactSymbolLabel(bEl)
                : `[${bEl.kind === 'instruction' ? bEl.opcode : 'EL'}]`;
            bodySvg.push(
              `<rect x="${bx - 22}" y="${brY - 13}" width="80" height="26" rx="3" fill="#FFFFFF" stroke="#475569" />`
            );
            bodySvg.push(
              `<text x="${bx + 18}" y="${brY + 4}" text-anchor="middle" fill="#0F172A" font-family="ui-monospace, monospace" font-size="10.5">${escSvg(label)}</text>`
            );
            bodySvg.push(
              `<text x="${bx + 18}" y="${brY - 16}" text-anchor="middle" fill="#1D4ED8" font-family="ui-monospace, monospace" font-size="10" font-weight="700">${escSvg(bEl.device?.address ?? '')}</text>`
            );
            bx += 102;
          }
        });

        // Outputs stacked cleanly on right side
        outputs.forEach((out, oIdx) => {
          const outY = wireY + oIdx * 48;
          if (oIdx > 0) {
            bodySvg.push(
              `<path d="M 734 ${wireY} L 734 ${outY} L ${rightRailX} ${outY}" fill="none" stroke="#1E293B" stroke-width="1.4" />`
            );
          }
          const lbl = outputSymbolLabel(out);
          const addr = out.device?.address ?? '';
          const opText =
            out.kind === 'instruction' && out.operands?.length
              ? ` ${out.operands.map((o) => o.reference.address).join(' ')}`
              : '';
          bodySvg.push(
            `<rect x="752" y="${outY - 15}" width="142" height="30" rx="4" fill="#FFFFFF" stroke="#0F172A" stroke-width="1.2" />`
          );
          bodySvg.push(
            `<text x="823" y="${outY + 4}" text-anchor="middle" fill="#0F172A" font-family="ui-monospace, monospace" font-size="11" font-weight="700">${escSvg(`${lbl} ${addr}`)}</text>`
          );
          if (opText.trim()) {
            bodySvg.push(
              `<text x="823" y="${outY + 25}" text-anchor="middle" fill="#475569" font-family="ui-monospace, monospace" font-size="9">${escSvg(opText.trim())}</text>`
            );
          }
        });

        cursorY += rungHeight;
      }
    }
  }

  const totalHeight = Math.max(260, cursorY + 36);
  const rawSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${totalHeight}" viewBox="0 0 ${width} ${totalHeight}">
  <rect x="0" y="0" width="${width}" height="${totalHeight}" fill="#FFFFFF" />
  <rect x="0" y="0" width="${width}" height="56" fill="#0F172A" />
  <text x="24" y="25" fill="#F8FAFC" font-family="sans-serif" font-size="15" font-weight="700">${escSvg(project?.name || 'PLC GENIUS Ladder Diagram')}</text>
  <text x="24" y="43" fill="#94A3B8" font-family="ui-monospace, monospace" font-size="11">${escSvg(`${(project?.manufacturer || 'mitsubishi').toUpperCase()} · ${project?.plcModel || ''} | Multi-Network Ladder Schematic (Docs Only)`)}</text>
  <line x1="${leftRailX}" y1="68" x2="${leftRailX}" y2="${totalHeight - 20}" stroke="#0F172A" stroke-width="3" />
  <line x1="${rightRailX}" y1="68" x2="${rightRailX}" y2="${totalHeight - 20}" stroke="#0F172A" stroke-width="3" />
  ${bodySvg.join('\n  ')}
</svg>`;

  return sanitizeSvgForExport(rawSvg);
}
