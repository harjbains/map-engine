import { useMemo, useState } from "react";
import { gbpFromPence } from "../uber/money.js";
import { type UberDashboard } from "../uber/types.js";
import "./uber-panels.css";

const formatWeekday = (date: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "Europe/London" }).format(new Date(`${date}T12:00:00Z`));

export function WeeklyPlanPanel({ dashboard, onCancel, onSave }: { dashboard: UberDashboard; onCancel: () => void; onSave: (amTargets: number[], pmTargets: number[]) => Promise<void> }) {
  const [dayTargets, setDayTargets] = useState<number[]>(() => 
    dashboard.days.map((day) => (day.amTargetPence ?? 0) + (day.pmTargetPence ?? 0))
  );
  
  const [editingDayIndex, setEditingDayIndex] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  const weeklyTargetPence = useMemo(() => {
    return dayTargets.reduce((a, b) => a + b, 0);
  }, [dayTargets]);

  const save = async () => {
    setSaving(true); setError(null);
    try { 
      // Save entire daily target into amTargets and 0 in pmTargets so day.targetPence = dayTarget
      await onSave(dayTargets, [0, 0, 0, 0, 0, 0, 0]); 
    } catch (reason) { 
      setError(reason instanceof Error ? reason.message : "Unable to save plan"); 
      setSaving(false); 
    }
  };
  
  const handleAdjust = (deltaPence: number) => {
    if (editingDayIndex === null) return;
    setDayTargets(prev => {
      const next = [...prev];
      next[editingDayIndex] = Math.max(0, next[editingDayIndex] + deltaPence);
      return next;
    });
  };

  return <section className="uber-panel" aria-label="Weekly plan" onClick={() => setEditingDayIndex(null)}>
    <header><div><small>MAP-ENGINE V3</small><h1>Weekly Plan</h1><p>Edit your daily targets</p></div><button type="button" className="uber-close-btn" aria-label="Close weekly plan" onClick={onCancel}>{"\u00D7"}</button></header>
    
    <div className="uber-plan-target">
      <label>WEEKLY TARGET</label>
      <div>{"\u00A3"}{gbpFromPence(weeklyTargetPence)}</div>
    </div>

    <div className="uber-plan-am-pm-grid">
      {dashboard.days.map((day, index) => {
        const isEditing = editingDayIndex === index;
        const isActive = dayTargets[index] > 0;
        
        return (
          <div key={day.date} className="uber-plan-day-column">
            <div className="day-name">{formatWeekday(day.date).toUpperCase()}</div>
            
            <div 
              onClick={(e) => { e.stopPropagation(); setEditingDayIndex(isEditing ? null : index); }}
              className={`shift-box am ${isEditing ? 'editing' : ''} ${isActive ? 'active' : ''}`}
              style={{ minHeight: '60px', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}
            >
              <div className="shift-label">TARGET</div>
              <div className="shift-val">{isActive ? `\u00A3${gbpFromPence(dayTargets[index])}` : 'OFF'}</div>
            </div>
          </div>
        );
      })}
    </div>

    {editingDayIndex !== null && (
      <div onClick={(e) => e.stopPropagation()} className="uber-plan-editor">
        <button type="button" onClick={() => handleAdjust(-2500)}>- {"\u00A3"}25</button>
        <div className="editor-val">
          {dayTargets[editingDayIndex] > 0 ? `\u00A3${gbpFromPence(dayTargets[editingDayIndex])}` : 'OFF'}
        </div>
        <button type="button" onClick={() => handleAdjust(2500)}>+ {"\u00A3"}25</button>
      </div>
    )}

    {error && <p className="uber-panel-error" role="alert">{error}</p>}
    <footer><button type="button" onClick={onCancel} disabled={saving}>CANCEL</button><button className="save" type="button" onClick={() => void save()} disabled={saving}>{saving ? "SAVING..." : "SAVE PLAN"}</button></footer>
  </section>;
}
