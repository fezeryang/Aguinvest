import React, { useState } from 'react';
import { BookOpen, Lock, Pause, Play, Wrench } from 'lucide-react';
import type { HarnessSkillDef, HarnessSkillId, HarnessToolDef } from '../../domain/types';

interface SkillRegistrySubPanelProps {
  skills: HarnessSkillDef[];
  tools: HarnessToolDef[];
  togglingSkillId: HarnessSkillId | null;
  onToggleSkillStatus: (skillId: HarnessSkillId, nextStatus: 'ACTIVE' | 'PAUSED') => Promise<void>;
  onSelectSkillForRun: (skillId: HarnessSkillId) => void;
}

export const SkillRegistrySubPanel: React.FC<SkillRegistrySubPanelProps> = ({
  skills,
  tools,
  togglingSkillId,
  onToggleSkillStatus,
  onSelectSkillForRun,
}) => {
  const [selectedSkillId, setSelectedSkillId] = useState<HarnessSkillId>(
    skills[0]?.id ?? 'skill-event-extract',
  );

  const selectedSkill = skills.find((s) => s.id === selectedSkillId) ?? skills[0] ?? null;

  return (
    <div className="space-y-6">
      {/* Top section: Agent Skills Registry (FR-05) */}
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-2 border-b border-slate-200 px-5 py-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <BookOpen className="h-4 w-4 text-slate-500" aria-hidden="true" />
              <span>投研 Agent Skills 能力目录</span>
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              标准化封装研究方法论、前置输入、工作步骤、质量红线与最小只读工具授权；暂停后的 Skill 将在服务端实时阻断执行。
            </p>
          </div>
          <div className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
            已启用 {skills.filter((s) => s.status === 'ACTIVE').length} / {skills.length} 项
          </div>
        </div>

        <div className="grid grid-cols-1 divide-y divide-slate-200 dark:divide-slate-800 lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          {/* Left: Skill list */}
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 lg:col-span-5">
            {skills.map((skill) => {
              const isSelected = selectedSkill?.id === skill.id;
              const isActive = skill.status === 'ACTIVE';
              return (
                <div
                  key={skill.id}
                  onClick={() => setSelectedSkillId(skill.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedSkillId(skill.id);
                    }
                  }}
                  className={`cursor-pointer px-5 py-3.5 transition-colors ${
                    isSelected
                      ? 'bg-slate-50 dark:bg-slate-800/60'
                      : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/30'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          {skill.name}
                        </span>
                        <span className="font-mono text-[11px] text-slate-400">
                          {skill.version}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        <span>{skill.id}</span>
                        <span>·</span>
                        <span>{skill.requiresLlmForDeepSynthesis ? 'DeepSeek 驱动' : '确定性引擎'}</span>
                        <span>·</span>
                        <span>{skill.allowedTools.length} 个只读工具</span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className={`font-mono text-[11px] font-semibold ${
                          isActive
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {isActive ? '启用中' : '已暂停'}
                      </span>
                      <button
                        type="button"
                        disabled={togglingSkillId === skill.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          void onToggleSkillStatus(skill.id, isActive ? 'PAUSED' : 'ACTIVE');
                        }}
                        className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        {isActive ? (
                          <>
                            <Pause className="h-3 w-3" aria-hidden="true" />
                            <span>暂停</span>
                          </>
                        ) : (
                          <>
                            <Play className="h-3 w-3" aria-hidden="true" />
                            <span>启用</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {skill.description}
                  </p>
                </div>
              );
            })}
          </div>

          {/* Right: Structured Skill Specification */}
          <div className="p-5 lg:col-span-7">
            {selectedSkill ? (
              <div className="space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                        {selectedSkill.name}
                      </h3>
                      <span className="font-mono text-xs text-slate-500">
                        {selectedSkill.id} · {selectedSkill.version}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                      {selectedSkill.stage} · 默认引擎：{selectedSkill.defaultModel ?? '跟随服务端默认'} · 只读权限边界
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={selectedSkill.status !== 'ACTIVE'}
                    onClick={() => onSelectSkillForRun(selectedSkill.id)}
                    className="whitespace-nowrap rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-sky-600 dark:hover:bg-sky-500"
                  >
                    在投研工作台运行此 Skill
                  </button>
                </div>

                <div>
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">研究方法论</h4>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {selectedSkill.methodology}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <div>
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">前置输入依赖</h4>
                    <ul className="mt-1.5 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                      {selectedSkill.requiredInputs.map((item, idx) => (
                        <li key={idx} className="leading-relaxed">
                          <span className="mr-1.5 font-mono text-slate-400">{idx + 1}.</span>
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">标准执行步骤</h4>
                    <ol className="mt-1.5 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                      {selectedSkill.workflowSteps.map((step, idx) => (
                        <li key={idx} className="leading-relaxed">
                          <span className="mr-1.5 font-mono text-slate-400">S{idx + 1}</span>
                          {step}
                        </li>
                      ))}
                    </ol>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-5 border-t border-slate-100 pt-4 dark:border-slate-800 sm:grid-cols-2">
                  <div>
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">质量与真实性准则</h4>
                    <ul className="mt-1.5 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                      {selectedSkill.qualityCriteria.map((c, idx) => (
                        <li key={idx} className="leading-relaxed">
                          · {c}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">局限性与失效边界</h4>
                    <ul className="mt-1.5 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                      {selectedSkill.limitations.map((l, idx) => (
                        <li key={idx} className="leading-relaxed">
                          · {l}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      最小权限授权工具集 ({selectedSkill.allowedTools.length})
                    </span>
                    <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                      READ_ONLY · 严禁交易与改账
                    </span>
                  </div>
                  <p className="mt-1.5 font-mono text-xs text-slate-700 dark:text-slate-300">
                    {selectedSkill.allowedTools.join('  ·  ')}
                  </p>
                  <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                    权限边界说明：{selectedSkill.boundaryNote}
                  </p>
                </div>
              </div>
            ) : (
              <p className="py-12 text-center text-xs text-slate-500">请从左侧选择一项 Skill 查看完整规格。</p>
            )}
          </div>
        </div>
      </section>

      {/* Bottom section: Read-Only Tool Registry Table (FR-05) */}
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-2 border-b border-slate-200 px-5 py-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Wrench className="h-4 w-4 text-slate-500" aria-hidden="true" />
              <span>只读工具注册表（Tool Registry）</span>
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              明确定义每个工具的输入输出契约、超时阈值与数据范围；所有写账、下单、风控覆写工具均在代码层永久拒绝。
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 font-mono text-xs font-medium text-emerald-700 dark:text-emerald-400">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{tools.length} 个只读工具 · 0 个交易/写库工具</span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
                <th className="px-5 py-2.5 font-medium whitespace-nowrap">工具名称</th>
                <th className="px-4 py-2.5 font-medium">能力说明与数据范围</th>
                <th className="px-4 py-2.5 font-medium whitespace-nowrap">输入契约</th>
                <th className="px-4 py-2.5 font-medium whitespace-nowrap">输出契约</th>
                <th className="px-4 py-2.5 font-medium whitespace-nowrap text-right">超时</th>
                <th className="px-5 py-2.5 font-medium whitespace-nowrap text-right">权限层级</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {tools.map((tool) => (
                <tr key={tool.name} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                  <td className="px-5 py-3 font-mono font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {tool.name}
                  </td>
                  <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                    <div>{tool.description}</div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      范围：{tool.dataScope}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                    {tool.inputContract}
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                    {tool.outputContract}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {tool.timeoutMs} ms
                  </td>
                  <td className="px-5 py-3 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                    只读
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
