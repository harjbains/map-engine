import { useEffect, useState } from "react";
import { TeslaUberDashboard } from "../dashboard/Dashboard.js";
import { DailyEarningsPanel } from "../dashboard/DailyEarningsPanel.js";
import { MileagePanel } from "../dashboard/MileagePanel.js";
import { WeeklyPlanPanel } from "../dashboard/WeeklyPlanPanel.js";
import { ShiftHistoryPanel } from "../dashboard/ShiftHistoryPanel.js";

import type { UberDashboard, WeeklySummary } from "../uber/types.js";
import type { EarningsTransition } from "../uber/milestones.js";
import "./v3-uber-overlay.css";

export function V3UberOverlay({ dashboard, preview, onSaveTodayEarnings, onSaveMileage, onSavePlan, onLoadHistory, onChangeDate, onSignOut, onStartShift, onEndShift, onUpdateShift, onDeleteShift, transition, darkMode, onToggleDarkMode, openTrigger }: {
  dashboard: UberDashboard; preview: boolean;
  onSaveTodayEarnings: (previewPence: number) => Promise<UberDashboard>;
  onSaveMileage: (milesTenths: number) => Promise<UberDashboard>;
  onSavePlan: (amTargets: number[], pmTargets: number[]) => Promise<UberDashboard>;
  onLoadHistory: () => Promise<WeeklySummary[]>;
  onChangeDate?: (date: string | null) => void;
  onSignOut?: () => Promise<void>;
  onStartShift: (shiftType: 'am' | 'pm', startEarnings: number) => Promise<UberDashboard>;
  onEndShift: (shiftId: string, endEarnings: number) => Promise<UberDashboard>;
  onUpdateShift?: (shiftId: string, updates: any) => Promise<UberDashboard>;
  onDeleteShift?: (shiftId: string) => Promise<UberDashboard>;
  transition: EarningsTransition | null;
  darkMode?: boolean;
  onToggleDarkMode?: () => void;
  openTrigger?: number;
}) {
  const [modal, setModal] = useState<"closed" | "dashboard" | "editor" | "mileage" | "plan" | "history" | "changelog" | "shifts">("closed");
  const [returnTo, setReturnTo] = useState<"closed" | "history" | "dashboard">("closed");

  useEffect(() => {
    if (openTrigger && openTrigger > 0) {
      setModal("dashboard");
    }
  }, [openTrigger]);

  /** The dashboard's ✕ or a tap outside: back to the map, and next time the dashboard opens on today. */
  const closeAll = () => { setModal("closed"); onChangeDate?.(null); };

  return (
    <>
      {modal !== "closed" && <div className="uber-modal-backdrop" role="presentation" onMouseDown={closeAll}>
        <section className="uber-modal" role="dialog" aria-modal="true" aria-label="Uber earnings dashboard" onMouseDown={(event) => event.stopPropagation()}>
          {modal === "dashboard" && <TeslaUberDashboard dashboard={dashboard} preview={preview} darkMode={darkMode} onToggleDarkMode={onToggleDarkMode} onClose={closeAll} onUpdate={() => {setReturnTo("dashboard"); setModal("editor");}} onMileage={() => {setReturnTo("dashboard"); setModal("mileage");}} onPlan={() => setModal("plan")} onShifts={() => setModal("shifts")} onUpdateHistoricalDay={(date) => {onChangeDate?.(date);}} {...(onChangeDate ? {onChangeDate} : {})} />}
          {modal === "editor" && <DailyEarningsPanel 
            darkMode={darkMode} 
            key={dashboard.today} 
            dashboard={dashboard} 
            onCancel={() => setModal(returnTo === "history" ? "history" : (returnTo === "closed" ? "closed" : "dashboard"))} 
            onSave={async (uberVal, boltVal) => { 
              let updatedDash = dashboard;

              // 1. Save Uber (mapped to shiftType 'am')
              const existingUber = updatedDash.shifts.find(s => (s.shiftType === 'am' || (s as any).operator === 'uber') && s.date === updatedDash.today);
              if (existingUber) {
                if (existingUber.status === 'active') {
                  updatedDash = await onEndShift(existingUber.id, uberVal);
                } else if (onUpdateShift) {
                  updatedDash = await onUpdateShift(existingUber.id, { endEarningsPence: uberVal, startEarningsPence: 0 });
                }
              } else if (uberVal > 0) {
                const afterStart = await onStartShift('am', 0);
                const newShift = afterStart.shifts.find(s => s.shiftType === 'am' && s.date === afterStart.today && s.status === 'active');
                if (newShift) {
                  updatedDash = await onEndShift(newShift.id, uberVal);
                } else {
                  updatedDash = afterStart;
                }
              }

              // 2. Save Bolt (mapped to shiftType 'pm')
              const existingBolt = updatedDash.shifts.find(s => (s.shiftType === 'pm' || (s as any).operator === 'bolt') && s.date === updatedDash.today);
              if (existingBolt) {
                if (existingBolt.status === 'active') {
                  updatedDash = await onEndShift(existingBolt.id, boltVal);
                } else if (onUpdateShift) {
                  updatedDash = await onUpdateShift(existingBolt.id, { endEarningsPence: boltVal, startEarningsPence: 0 });
                }
              } else if (boltVal > 0) {
                const afterStart = await onStartShift('pm', 0);
                const newShift = afterStart.shifts.find(s => s.shiftType === 'pm' && s.date === afterStart.today && s.status === 'active');
                if (newShift) {
                  updatedDash = await onEndShift(newShift.id, boltVal);
                } else {
                  updatedDash = afterStart;
                }
              }

              const total = uberVal + boltVal;
              await onSaveTodayEarnings(total);
              // Saving keeps the dashboard open, on the day just edited.
              setModal("dashboard");
            }} 
          />}
          {modal === "mileage" && <MileagePanel darkMode={darkMode} key={dashboard.today} dashboard={dashboard} onCancel={() => setModal(returnTo === "history" ? "history" : (returnTo === "closed" ? "closed" : "dashboard"))} onSave={async (miles) => { await onSaveMileage(miles); setModal("dashboard"); }} />}
          {modal === "shifts" && <ShiftHistoryPanel darkMode={darkMode} dashboard={dashboard} onUpdateShift={onUpdateShift} onDeleteShift={onDeleteShift} onClose={() => setModal("dashboard")} />}
          {modal === "plan" && <WeeklyPlanPanel dashboard={dashboard} onCancel={() => setModal("dashboard")} onSave={async (amTargets, pmTargets) => { await onSavePlan(amTargets, pmTargets); setModal("closed"); onChangeDate?.(null); }} />}
        </section>
      </div>}
    </>
  );
}
