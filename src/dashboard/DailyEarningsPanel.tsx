import { useState } from "react";
import type { UberDashboard } from "../uber/types.js";
import { gbpFromPence } from "../uber/money.js";
import "./daily-earnings.css";

const longDate = (date: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" }).format(new Date(`${date}T12:00:00Z`));
const isoWeek = (date: string) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
};

export function DailyEarningsPanel({ 
  dashboard, 
  onCancel, 
  onSave, 
  darkMode 
}: { 
  dashboard: UberDashboard; 
  onCancel: () => void; 
  onSave: (uberPence: number, boltPence: number) => Promise<void>; 
  darkMode?: boolean 
}) {
  const todayPlan = dashboard.days.find(d => d.date === dashboard.today);
  const todayTarget = dashboard.todayTargetPence ?? ((todayPlan?.amTargetPence ?? 0) + (todayPlan?.pmTargetPence ?? 0));
  
  const uberShift = dashboard.shifts.find(s => (s.shiftType === 'am' || (s as any).operator === 'uber') && s.date === dashboard.today);
  const boltShift = dashboard.shifts.find(s => (s.shiftType === 'pm' || (s as any).operator === 'bolt') && s.date === dashboard.today);
  
  const rawUber = uberShift ? Math.max(0, (uberShift.endEarningsPence ?? 0) - (uberShift.startEarningsPence ?? 0)) : 0;
  const rawBolt = boltShift ? Math.max(0, (boltShift.endEarningsPence ?? 0) - (boltShift.startEarningsPence ?? 0)) : 0;

  // Default attribution: if no shifts recorded yet, attribute today's existing total to Uber
  const uberInitial = (uberShift || boltShift) ? rawUber : dashboard.todayEarningsPence;
  const boltInitial = rawBolt;

  const [activeOperator, setActiveOperator] = useState<'uber' | 'bolt'>('uber');
  const [uberVal, setUberVal] = useState(uberInitial);
  const [boltVal, setBoltVal] = useState(boltInitial);
  const [saving, setSaving] = useState(false);

  const currentVal = activeOperator === 'uber' ? uberVal : boltVal;

  const add = (amountPence: number) => {
    if (activeOperator === 'uber') {
      setUberVal(v => Math.max(0, v + amountPence));
    } else {
      setBoltVal(v => Math.max(0, v + amountPence));
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const num = parseFloat(e.target.value);
    const val = (!isNaN(num) && num >= 0) ? Math.round(num * 100) : 0;
    if (activeOperator === 'uber') {
      setUberVal(val);
    } else {
      setBoltVal(val);
    }
  };

  const dayTotal = uberVal + boltVal;
  const diff = dayTotal - todayTarget;

  return (
    <div className={`v2-earnings-modal ${darkMode ? "dark" : ""}`}>
      <header className="v2-earnings-header">
        <div className="v2-brand">
          <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M12 2L2 22h20L12 2z"/></svg>
          MAP-ENGINE V3
        </div>
        <button className="v2-close" onClick={onCancel} aria-label="Close">✕</button>
      </header>

      <div className="v2-title-row">
        <div className="v2-title-left">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#2b75d6" strokeWidth="2"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4" fill="#2b75d6"/></svg>
            <h2>Update Earnings</h2>
          </div>
          <div className="v2-date">{longDate(dashboard.today)}</div>
        </div>
        <div className="v2-week-badge">Week {isoWeek(dashboard.today)}</div>
      </div>

      {/* Operator Selector: Highlights which operator we are updating */}
      <div className="operator-selector-row">
        <button 
          type="button"
          onClick={() => setActiveOperator('uber')}
          className={`operator-tab-btn uber ${activeOperator === 'uber' ? 'active' : ''}`}
        >
          <div className="operator-tab-top">
            <span style={{ fontSize: '16px' }}>🚗</span>
            <span className="operator-title">UBER</span>
          </div>
          <div className="operator-tab-amount">£{gbpFromPence(uberVal)}</div>
        </button>

        <button 
          type="button"
          onClick={() => setActiveOperator('bolt')}
          className={`operator-tab-btn bolt ${activeOperator === 'bolt' ? 'active' : ''}`}
        >
          <div className="operator-tab-top">
            <span style={{ fontSize: '16px' }}>⚡</span>
            <span className="operator-title">BOLT</span>
          </div>
          <div className="operator-tab-amount">£{gbpFromPence(boltVal)}</div>
        </button>
      </div>

      {/* Selected Operator Input Card */}
      <div className="v2-pm-current-card" style={{ 
        borderColor: activeOperator === 'uber' ? '#3b82f6' : '#10b981',
        background: activeOperator === 'uber' 
          ? (darkMode ? 'rgba(30, 58, 138, 0.25)' : '#eff6ff') 
          : (darkMode ? 'rgba(6, 78, 59, 0.25)' : '#ecfdf5')
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ 
              fontSize: '12px', 
              fontWeight: 800, 
              letterSpacing: '0.06em', 
              color: activeOperator === 'uber' ? (darkMode ? '#93c5fd' : '#1e40af') : (darkMode ? '#6ee7b7' : '#065f46'), 
              textTransform: 'uppercase' 
            }}>
              {activeOperator === 'uber' ? '🚗 UBER' : '⚡ BOLT'} EARNINGS (TODAY)
            </div>
            <div style={{ fontSize: '11px', color: darkMode ? '#94a3b8' : '#64748b', marginTop: '2px' }}>
              Amount earned from {activeOperator === 'uber' ? 'Uber' : 'Bolt'} today
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <span style={{ 
              fontSize: '22px', 
              fontWeight: 800, 
              color: activeOperator === 'uber' ? '#2563eb' : '#059669' 
            }}>£</span>
            <input
              type="number"
              step="0.01"
              min="0"
              value={(currentVal / 100).toFixed(2)}
              onChange={handleInputChange}
              className="v2-earnings-input"
              style={{ width: '110px', fontWeight: 800 }}
            />
          </div>
        </div>
      </div>

      {/* Quick Adjustment Buttons for Active Operator */}
      <div className="v2-btn-grid">
        <button type="button" className="v2-btn-add" onClick={() => add(100)}>+£1</button>
        <button type="button" className="v2-btn-add" onClick={() => add(500)}>+£5</button>
        <button type="button" className="v2-btn-add" onClick={() => add(1000)}>+£10</button>
        <button type="button" className="v2-btn-add" onClick={() => add(2000)}>+£20</button>
        
        <button type="button" className="v2-btn-sub" onClick={() => add(-100)}>-£1</button>
        <button type="button" className="v2-btn-sub" onClick={() => add(-500)}>-£5</button>
        <button type="button" className="v2-btn-sub" onClick={() => add(-1000)}>-£10</button>
        <button type="button" className="v2-btn-sub" onClick={() => add(-2000)}>-£20</button>
      </div>

      {/* Combined Day Status Box */}
      <div className="v2-status-box">
        <div className="v2-status-left">
          <div className="v2-status-label">DAY TOTAL (ALL OPERATORS)</div>
          <div style={{ fontSize: '26px', fontWeight: 800, color: '#10b981', margin: '2px 0' }}>
            £{gbpFromPence(dayTotal)}
          </div>
          <div className="v2-status-sub">
            Target for Day: £{gbpFromPence(todayTarget)}
          </div>
        </div>
        <div className="v2-status-divider"></div>
        <div className="v2-status-right">
          <div className="v2-status-label">Difference</div>
          <div className={`v2-status-diff ${diff >= 0 ? "positive" : "negative"}`}>
            {diff < 0 ? "-" : "+"}£{gbpFromPence(Math.abs(diff))}
          </div>
          <div className={`v2-status-sub ${diff >= 0 ? "positive-text" : "negative-text"}`}>
            {diff >= 0 ? "Ahead of target" : "Behind target"}
          </div>
        </div>
      </div>

      <div style={{ textAlign: 'center', fontSize: '12px', color: darkMode ? '#94a3b8' : '#64748b' }}>
        Day Total: <strong>£{gbpFromPence(dayTotal)}</strong>
        <span> (Uber: £{gbpFromPence(uberVal)} + Bolt: £{gbpFromPence(boltVal)})</span>
      </div>

      <div className="v2-action-row">
        <button type="button" className="v2-btn-cancel" onClick={onCancel} disabled={saving}>CANCEL</button>
        <button 
          type="button"
          className="v2-btn-save" 
          disabled={saving}
          onClick={async () => {
            setSaving(true);
            try {
              await onSave(uberVal, boltVal);
            } finally {
              setSaving(false);
            }
          }}
        >
          {saving ? "SAVING..." : `SAVE EARNINGS (£${gbpFromPence(dayTotal)})`}
        </button>
      </div>
    </div>
  );
}
