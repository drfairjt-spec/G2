import React from "react";
import { Check, ChevronDown } from "lucide-react";
import { SERVICE_CATALOG, CLINIC_LABEL } from "../../serviceCatalog";
import { toPersianDigits } from "../../utils/shamsi";

interface ServicePickerProps {
  value: string[];
  onChange: (next: string[]) => void;
}

/**
 * Choose services from the full catalogue (~150), grouped by category and
 * sub-group. Categories fold open; each shows how many are chosen and each
 * sub-group can be chosen whole.
 */
export default function ServicePicker({ value, onChange }: ServicePickerProps) {
  const chosen = new Set(value);
  const toggle = (id: string) => onChange(chosen.has(id) ? value.filter(v => v !== id) : [...value, id]);
  const setGroup = (ids: string[], on: boolean) =>
    onChange(on ? Array.from(new Set([...value, ...ids])) : value.filter(v => !ids.includes(v)));

  return (
    <div className="space-y-2 max-h-96 overflow-y-auto p-2 bg-slate-50 rounded-xl border border-slate-200">
      {SERVICE_CATALOG.map(cat => {
        const all = cat.groups.flatMap(gr => gr.services.map(s => s.id));
        const count = all.filter(id => chosen.has(id)).length;
        return (
          <details key={cat.id} className="group bg-white rounded-xl border border-slate-200" open={count > 0}>
            <summary className="list-none flex items-center justify-between gap-2 px-3 min-h-11 cursor-pointer text-xs font-bold text-slate-800">
              <span>{cat.name}</span>
              <span className="flex items-center gap-2">
                {count > 0 && (
                  <span className="text-caption bg-primary-soft text-primary-hover rounded-full px-2 py-0.5">
                    {toPersianDigits(count)} از {toPersianDigits(all.length)}
                  </span>
                )}
                <ChevronDown className="w-4 h-4 text-slate-500 transition-transform group-open:rotate-180" aria-hidden />
              </span>
            </summary>
            <div className="px-3 pb-3 space-y-3">
              {cat.groups.map(gr => {
                const ids = gr.services.map(s => s.id);
                const allOn = ids.every(id => chosen.has(id));
                return (
                  <fieldset key={gr.id} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <legend className="text-caption font-bold text-slate-600">{gr.name}</legend>
                      <button
                        type="button"
                        onClick={() => setGroup(ids, !allOn)}
                        className="text-caption font-bold text-primary hover:text-primary-hover cursor-pointer px-1"
                      >
                        {allOn ? "حذف همه" : "انتخاب همه"}
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {gr.services.map(s => {
                        const on = chosen.has(s.id);
                        return (
                          <button
                            key={s.id}
                            type="button"
                            role="checkbox"
                            aria-checked={on}
                            onClick={() => toggle(s.id)}
                            className={`min-h-11 px-2.5 py-1.5 rounded-lg text-right border text-xs transition-colors flex items-center justify-between gap-1.5 cursor-pointer ${
                              on ? "bg-primary/5 border-primary text-primary font-bold" : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                            }`}
                          >
                            <span className="min-w-0 [overflow-wrap:anywhere]">
                              {s.name}
                              {s.clinicOnly && (
                                <span className="mr-1.5 inline-block text-caption font-bold text-accent bg-accent-soft rounded px-1.5">{CLINIC_LABEL}</span>
                              )}
                            </span>
                            <span className={`w-4 h-4 shrink-0 rounded flex items-center justify-center ${on ? "bg-primary text-white" : "border border-slate-300 bg-white"}`}>
                              {on && <Check className="w-3 h-3" aria-hidden />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>
                );
              })}
            </div>
          </details>
        );
      })}
    </div>
  );
}
