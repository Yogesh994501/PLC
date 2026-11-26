import React, { useMemo, useState } from 'react';
import { Check, Cpu, Layers, ShieldAlert } from 'lucide-react';
import { ManufacturerId } from '../core/types';
import { isWorkspaceSupportedManufacturer } from '../core/universal-bridge';
import { manufacturerRegistry } from '../../manufacturers/core/index';
import type { CapabilitySupportLevel, UniversalManufacturerAdapter } from '../../manufacturers/core/types';
import { SegmentedPillGroup, SpecularButton } from './ui/MicroButtons';

interface ManufacturersMatrixProps {
  activeManufacturer: ManufacturerId;
  onSelectManufacturer: (mfg: ManufacturerId) => void;
  onOpenEditor?: () => void;
}

const CAPABILITY_BADGE_CLASS: Record<CapabilitySupportLevel, string> = {
  FULL: 'border-emerald-700/60 bg-emerald-950/40 text-emerald-300',
  PARTIAL: 'border-amber-700/60 bg-amber-950/40 text-amber-300',
  DIAGNOSTIC_ONLY: 'border-blue-700/60 bg-blue-950/40 text-blue-300',
  UNSUPPORTED: 'border-[#2E3744] bg-[#14171D] text-[#7D899C]',
};

const STATUS_BADGE_CLASS: Record<UniversalManufacturerAdapter['status'], string> = {
  VERIFIED_IN_OFFICIAL_SOFTWARE: 'text-emerald-300',
  TESTED: 'text-emerald-400',
  IMPLEMENTED: 'text-emerald-400',
  IN_DEVELOPMENT: 'text-amber-400',
  SCAFFOLDED: 'text-sky-300',
  PLANNED: 'text-[#9AA6B8]',
};

export const ManufacturersMatrix: React.FC<ManufacturersMatrixProps> = ({
  activeManufacturer,
  onSelectManufacturer,
  onOpenEditor,
}) => {
  const [tierFilter, setTierFilter] = useState<'ALL' | 1 | 2 | 3>('ALL');

  const adapters = useMemo(() => {
    const all = manufacturerRegistry.listManufacturers();
    return tierFilter === 'ALL' ? all : all.filter((a) => a.priorityTier === tierFilter);
  }, [tierFilter]);

  return (
    <div className="flex-1 overflow-y-auto bg-[#0B0F17] p-6 text-[#D7DEE8]">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white">
              Manufacturer Ecosystem &amp; Compatibility Matrix
            </h1>
            <p className="mt-1 text-sm text-[#8F9BAE]">
              Live registry of all {manufacturerRegistry.listManufacturers().length} PLC manufacturer
              adapters across Tiers 1–3. PLC GENIUS never fabricates proprietary binaries or claims
              unverified official vendor compilation.
            </p>
          </div>

          <SegmentedPillGroup
            layoutId="mfg-tier-filter"
            ariaLabel="Filter manufacturers by implementation tier"
            wrap
            size="sm"
            value={String(tierFilter) as 'ALL' | '1' | '2' | '3'}
            onChange={(val) =>
              setTierFilter(val === 'ALL' ? 'ALL' : (Number(val) as 1 | 2 | 3))
            }
            items={[
              { id: 'ALL', label: 'All Vendors (13)' },
              { id: '1', label: 'Tier 1 (Core)' },
              { id: '2', label: 'Tier 2 (Major PLCs)' },
              { id: '3', label: 'Tier 3 (Roadmap)' },
            ]}
          />
        </div>

        {/* Honesty & Safety Notice */}
        <div className="rounded-lg border border-amber-700/40 bg-amber-950/20 p-4 text-xs text-amber-100/90 flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div className="space-y-1">
            <div className="font-semibold text-amber-200">
              Engineering Software Verification &amp; Tier Transparency Policy
            </div>
            <p className="leading-relaxed">
              Tier 1 (Mitsubishi FX5U, Generic IEC 61131-3) and Tier 2 (Siemens S7-1200/1500, Rockwell
              Logix 5000, Omron NX/NJ, Schneider Modicon M241/M251) provide active deterministic validation
              and preview capabilities. Tier 3 entries explicitly mark <code>SCAFFOLDED</code> /{' '}
              <code>PLANNED</code> boundaries before full device/instruction sets are added.
            </p>
          </div>
        </div>

        {/* Adapter Cards Grid */}
        <div className="space-y-4">
          {adapters.map((adapter) => {
            const workspaceMfgId: ManufacturerId | null = isWorkspaceSupportedManufacturer(adapter.id)
              ? adapter.id
              : null;
            const isSelected = workspaceMfgId !== null && workspaceMfgId === activeManufacturer;
            const totalModels = adapter.families.reduce((acc, f) => acc + f.models.length, 0);
            const primaryModel = adapter.families[0]?.models[0]?.name;

            return (
              <div
                key={adapter.id}
                data-testid={`mfg-card-${adapter.id}`}
                className={`rounded-lg border bg-[#141B26] p-5 transition-colors shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] ${
                  isSelected ? 'border-blue-500/80 shadow-[0_0_20px_rgba(59,130,246,0.12)]' : 'border-white/[0.08]'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#242B36] pb-3.5">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Cpu className="h-4 w-4 text-blue-400" />
                      <h2 className="text-base font-bold text-white">
                        {adapter.name}
                        {primaryModel ? ` — ${primaryModel}` : ''}
                      </h2>
                      <span className="inline-flex items-center gap-1 rounded border border-[#323C4B] bg-[#14171D] px-2 py-0.5 font-mono text-[10px] text-blue-300">
                        <Layers className="h-3 w-3" />
                        Tier {adapter.priorityTier}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#8F9BAE]">
                      <span>IDE: {adapter.engineeringSoftware}</span>
                      <span>·</span>
                      <span>
                        {adapter.families.length} family · {totalModels} CPU model
                        {totalModels === 1 ? '' : 's'}
                      </span>
                      <span>·</span>
                      <span className={`font-semibold ${STATUS_BADGE_CLASS[adapter.status]}`}>
                        Status: {adapter.status}
                      </span>
                    </div>
                    <p className="text-xs text-[#9AA6B8]">{adapter.summary}</p>
                  </div>

                  {workspaceMfgId ? (
                    <SpecularButton
                      variant={isSelected ? 'primary' : 'surface'}
                      size="sm"
                      onClick={() => onSelectManufacturer(workspaceMfgId)}
                    >
                      {isSelected && <Check className="h-3.5 w-3.5" />}
                      {isSelected ? 'Active Workspace Target' : 'Select in Workspace'}
                    </SpecularButton>
                  ) : (
                    <SpecularButton
                      variant="surface"
                      size="sm"
                      onClick={() => onOpenEditor?.()}
                      disabled={!onOpenEditor}
                    >
                      {adapter.id === 'universal'
                        ? 'Use Generic IEC in Ladder Editor'
                        : 'Open Ladder Editor (Universal)'}
                    </SpecularButton>
                  )}
                </div>

                <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3 text-xs">
                  <div>
                    <div className="mb-1.5 font-semibold text-[#A0ACC0]">Device Addressing</div>
                    {adapter.deviceCatalogue.length === 0 ? (
                      <p className="text-[#7D899C]">
                        Device catalog pending ({adapter.status}). Use Generic IEC symbols in Ladder
                        Editor.
                      </p>
                    ) : (
                      <div className="space-y-1">
                        {adapter.deviceCatalogue.slice(0, 6).map((dr) => (
                          <div key={dr.code} className="font-mono text-[11px] text-[#CBD5E1]">
                            <span className="font-semibold text-blue-300">{dr.code}</span>{' '}
                            <span className="font-sans text-[#8F9BAE]">({dr.syntaxExample})</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="mb-1.5 font-semibold text-[#A0ACC0]">Capabilities</div>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          ['Addressing', adapter.capabilities.addressParsing],
                          ['Validation', adapter.capabilities.validation],
                          ['Code Preview', adapter.capabilities.compilationPreview],
                          ['Simulation', adapter.capabilities.simulation],
                          ['Export', adapter.capabilities.exportSupport],
                        ] as const
                      ).map(([capName, level]) => (
                        <span
                          key={capName}
                          className={`rounded border px-2 py-0.5 font-mono text-[10px] ${CAPABILITY_BADGE_CLASS[level]}`}
                        >
                          {capName}: {level}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 font-semibold text-[#A0ACC0]">
                      Boundaries &amp; Limitations
                    </div>
                    {adapter.unsupportedFeatureWarnings.length > 0 ? (
                      <ul className="space-y-1 text-[#9AA6B8] leading-relaxed list-disc pl-4">
                        {adapter.unsupportedFeatureWarnings.slice(0, 2).map((warn) => (
                          <li key={warn}>{warn}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[#9AA6B8] leading-relaxed">
                        Supports deterministic rules in PLC GENIUS; official hardware deployment still
                        requires verification in {adapter.engineeringSoftware}.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
